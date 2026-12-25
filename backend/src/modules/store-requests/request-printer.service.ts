import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { branchDevices, requestPrints, systemSettings } from "../../db/schema";
import { getTenant, requireBranchId, requireBusinessId, tenantInsert } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import type { Paper } from "../../common/print/paper";
import { soldPaper } from "./request-papers";
import { OrdersGateway } from "../order/orders.gateway";

// Request printing. The owner picks a printer (one that a till of this branch
// has) for each kind of paper; the till with that printer prints it.
//
//   item       a new item request prints by itself
//   purchase   a new purchase request prints by itself
//   lists      history and store item lists, when someone taps Print
//   sold       the owner's items sold, picked on that page when they print
//
// No printer picked = nothing prints by itself, and Print opens the normal
// print window on that phone or computer.

export const PRINT_KINDS = ["item", "purchase", "lists", "sold"] as const;
export type PrintKind = (typeof PRINT_KINDS)[number];
type Pick = { device_id: string; printer: string };
type Picks = Record<PrintKind, Pick | null>;

const SETTING_KEY = "request_printers";
/** A paper older than this is not printed any more: it would only confuse. */
const TOO_OLD_HOURS = 24;
/** A till that took a paper and never answered: give it out again after this. */
const LOST_MINUTES = 3;
const KEEP_DAYS = 14;
/** The till asks at least every 15 s; its "last seen" is written once a minute. */
const TILL_ON_MS = 3 * 60_000;
/** A till not seen for this long is an old one (set up again, or gone). */
const TILL_GONE_MS = 7 * 24 * 60 * 60_000;

@Injectable()
export class RequestPrinterService {
  private readonly logger = new Logger(RequestPrinterService.name);

  constructor(private readonly gateway: OrdersGateway) {}

  // ── the owner's choice ────────────────────────────────────────────────

  private assertOwner() {
    const t = getTenant();
    if (t?.signedIn && (t.scope === "owner" || t.scope === "platform" || isAllAccessRole(t.role))) return;
    throw new ForbiddenException("Only the owner can change this.");
  }

  private async picks(): Promise<Picks> {
    const [row] = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(and(eq(systemSettings.branch_id, requireBranchId()), eq(systemSettings.key, SETTING_KEY)));
    let saved: Record<string, Partial<Pick> | null> = {};
    try {
      saved = JSON.parse(row?.value ?? "{}") ?? {};
    } catch {
      // a broken value counts as nothing picked
    }
    const one = (k: PrintKind) => {
      const p = saved[k];
      return p?.device_id && p.printer ? { device_id: String(p.device_id), printer: String(p.printer) } : null;
    };
    return { item: one("item"), purchase: one("purchase"), lists: one("lists"), sold: one("sold") };
  }

  private tills() {
    return db
      .select({
        id: branchDevices.id,
        name: branchDevices.name,
        printers: branchDevices.printers,
        last_seen_at: branchDevices.last_seen_at,
      })
      .from(branchDevices)
      .where(
        and(
          eq(branchDevices.branch_id, requireBranchId()),
          eq(branchDevices.kind, "pos"),
          eq(branchDevices.status, "active"),
        ),
      )
      .orderBy(desc(branchDevices.last_seen_at));
  }

  async setup() {
    this.assertOwner();
    const [picks, tills] = [await this.picks(), await this.tills()];
    // Papers that should be out by now, so the owner sees a printer problem.
    const [stuck] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(requestPrints)
      .where(
        and(
          eq(requestPrints.branch_id, requireBranchId()),
          inArray(requestPrints.status, ["waiting", "printing"]),
          sql`${requestPrints.created_at} > now() - make_interval(hours => ${TOO_OLD_HOURS})`,
          sql`${requestPrints.created_at} < now() - interval '1 minute'`,
        ),
      );
    return {
      picks,
      tills: tills
        // Tills in use that told us their printers, and any till already picked.
        .filter((d) => (d.printers?.length && isSeen(d.last_seen_at, TILL_GONE_MS)) || PRINT_KINDS.some((k) => picks[k]?.device_id === d.id))
        .map((d) => ({ id: d.id, name: d.name, on: isOn(d.last_seen_at), printers: d.printers ?? [] })),
      stuck: Number(stuck?.n ?? 0),
    };
  }

  /** Body: { kind, device_id, printer }, or { kind, printer: null } for no printer. */
  async save(body: { kind?: unknown; device_id?: unknown; printer?: unknown }) {
    this.assertOwner();
    const kind = body?.kind as PrintKind;
    if (!PRINT_KINDS.includes(kind)) throw new BadRequestException("Pick a printer.");
    const picks = await this.picks();
    if (body.printer == null) picks[kind] = null;
    else {
      const till = (await this.tills()).find((d) => d.id === body.device_id);
      const printer = String(body.printer);
      if (!till?.printers?.includes(printer)) throw new NotFoundException("We couldn't find that printer. Look again.");
      picks[kind] = { device_id: till.id, printer };
    }
    const value = JSON.stringify(picks);
    await db
      .insert(systemSettings)
      .values({ ...tenantInsert(), key: SETTING_KEY, value })
      .onConflictDoUpdate({
        target: [systemSettings.branch_id, systemSettings.key],
        set: { value, updated_at: new Date() },
      });
    return this.setup();
  }

  /** The owner tries a printer. */
  async test(kind: unknown) {
    this.assertOwner();
    if (!PRINT_KINDS.includes(kind as PrintKind)) throw new BadRequestException("Pick a printer.");
    const sent = await this.send(kind as PrintKind, {
      title: "Test paper",
      time: new Date().toISOString(),
      parts: [{ info: [], items: [], note: "This printer works." }],
    });
    if (!sent.sent) throw new BadRequestException("Pick a printer first.");
    return sent;
  }

  /** The owner prints items sold, as the page shows it. */
  async printSold(sold: unknown) {
    this.assertOwner();
    const paper = soldPaper(sold);
    const sent = await this.send("sold", paper);
    return { ...sent, paper: sent.sent ? null : paper };
  }

  // ── sending a paper ───────────────────────────────────────────────────

  /** Give the paper to the picked printer. { sent: false } when none is picked. */
  async send(kind: PrintKind, paper: Paper): Promise<{ sent: boolean; till_on: boolean }> {
    const pick = (await this.picks())[kind];
    if (!pick) return { sent: false, till_on: false };
    const till = (await this.tills()).find((d) => d.id === pick.device_id);
    // That till was taken away: same as no printer.
    if (!till) return { sent: false, till_on: false };

    const branchId = requireBranchId();
    await db.insert(requestPrints).values({
      ...tenantInsert(),
      device_id: till.id,
      printer: pick.printer,
      paper,
      created_by: getTenant()?.userId ?? null,
    });
    await db
      .delete(requestPrints)
      .where(
        and(
          eq(requestPrints.branch_id, branchId),
          sql`${requestPrints.created_at} < now() - make_interval(days => ${KEEP_DAYS})`,
        ),
      );
    this.gateway.notifyRequestPaper(branchId);
    return { sent: true, till_on: isOn(till.last_seen_at) };
  }

  /** For papers that print by themselves: a printer problem never stops a request. */
  async sendQuietly(kind: PrintKind, paper: () => Paper): Promise<void> {
    try {
      await this.send(kind, paper());
    } catch (e) {
      this.logger.error("Request paper not sent", e as Error);
    }
  }

  // ── the till ──────────────────────────────────────────────────────────

  private deviceId(): string {
    const id = getTenant()?.deviceId;
    if (!id) throw new ForbiddenException("Only a till can do this.");
    return id;
  }

  /** The till says which printers it has. */
  async setPrinters(names: unknown) {
    const list = Array.isArray(names)
      ? [...new Set(names.map((n) => String(n ?? "").trim()).filter((n) => n && n.length <= 200))].slice(0, 30)
      : [];
    await db
      .update(branchDevices)
      .set({ printers: list })
      .where(and(eq(branchDevices.id, this.deviceId()), eq(branchDevices.kind, "pos"), eq(branchDevices.branch_id, requireBranchId())));
    return { printers: list };
  }

  /** The till takes its next papers. Each is given out once, also to two windows. */
  async take() {
    const deviceId = this.deviceId();
    const next = db
      .select({ id: requestPrints.id })
      .from(requestPrints)
      .where(
        and(
          eq(requestPrints.device_id, deviceId),
          sql`${requestPrints.created_at} > now() - make_interval(hours => ${TOO_OLD_HOURS})`,
          or(
            and(eq(requestPrints.status, "waiting"), sql`${requestPrints.next_try_at} <= now()`),
            and(
              eq(requestPrints.status, "printing"),
              or(
                isNull(requestPrints.taken_at),
                lt(requestPrints.taken_at, sql`now() - make_interval(mins => ${LOST_MINUTES})`),
              ),
            ),
          ),
        ),
      )
      .orderBy(requestPrints.created_at)
      .limit(5)
      .for("update", { skipLocked: true });
    const rows = await db
      .update(requestPrints)
      .set({ status: "printing", taken_at: sql`now()` })
      .where(inArray(requestPrints.id, next))
      .returning();
    rows.sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
    return { papers: rows.map((r) => ({ id: r.id, printer: r.printer, paper: r.paper })) };
  }

  /** The till says it printed, or what went wrong (then it comes again soon). */
  async finish(id: string, body: { ok?: unknown; error?: unknown }) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundException("We couldn't find that paper.");
    const ok = body?.ok === true;
    await db
      .update(requestPrints)
      .set(
        ok
          ? { status: "printed", printed_at: new Date(), error: null }
          : {
              status: "waiting",
              tries: sql`${requestPrints.tries} + 1`,
              error: String(body?.error ?? "").slice(0, 500) || null,
              // 10 s, 20 s, 30 s … at most 2 minutes.
              next_try_at: sql`now() + make_interval(secs => least(120, 10 * (${requestPrints.tries} + 1)))`,
            },
      )
      .where(and(eq(requestPrints.id, id), eq(requestPrints.device_id, this.deviceId()), eq(requestPrints.status, "printing")));
    return { ok };
  }
}

const isSeen = (seen: Date | null, within: number) => !!seen && Date.now() - seen.getTime() < within;
const isOn = (seen: Date | null) => isSeen(seen, TILL_ON_MS);
