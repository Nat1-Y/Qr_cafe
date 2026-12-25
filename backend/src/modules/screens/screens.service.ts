import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { businesses } from "../../db/tables/businesses.table";
import { platformAuditLogs } from "../../db/tables/platform-audit-logs.table";
import { users } from "../../db/tables/users.table";
import { getTenant, requireBranchId, requireBusinessId } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { normalizeRole } from "../../common/permissions/roles";
import { SettingsService } from "../settings/settings.service";
import { OrdersGateway } from "../order/orders.gateway";
import { StaffPushService } from "../web-push/staff-push.service";
import {
  MODE_KEY,
  MODE_SINCE_KEY,
  SCREENS_KEY,
  SCREEN_ROLES,
  ScreenInputError,
  cleanCounts,
  cleanScreens,
  markOf,
  modeOf,
  nextMark,
  onPaper,
  parseMode,
  parseStatus,
  screenView,
  serializeScreens,
  withSince,
  type Screen,
  type ScreenMode,
  type ScreenOrder,
  type ScreenOrderRow,
} from "./screen-rules";
import { branchScreens, businessMode, matchingScreens, modeSinceMs } from "./screen-store";

const rowsOf = <T>(res: unknown): T[] => ((res as { rows?: T[] })?.rows ?? []) as T[];

/** How far back a tablet looks for orders. */
const LOOK_BACK_HOURS = 12;
/** A finished order nobody touched on the tablet leaves it after this long. */
const FINISHED_MS = 2 * 60 * 60_000;
/** Ready orders stay in the "Ready" list this long. */
const READY_SHOWN_MS = 3 * 60 * 60_000;

const personName = sql.raw(
  "coalesce(nullif(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.name, u.username)",
);

function asInput<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ScreenInputError) throw new BadRequestException(e.message);
    throw e;
  }
}

@Injectable()
export class ScreensService {
  constructor(
    private readonly settings: SettingsService,
    private readonly gateway: OrdersGateway,
    private readonly staffPush: StaffPushService,
  ) {}

  private isOwner() {
    const t = getTenant();
    return t?.scope === "owner" || t?.scope === "platform" || isAllAccessRole(t?.role);
  }

  /** Owners and managers set up tablets. */
  private assertManager() {
    const role = normalizeRole(getTenant()?.role ?? "");
    if (!this.isOwner() && role !== "admin") throw new ForbiddenException("Only the owner or manager can set up tablets.");
  }

  // ── Platform admin ──────────────────────────────────────────────────────────

  async getMode(businessId: string): Promise<{ mode: ScreenMode }> {
    const [row] = await db.select({ meta: businesses.meta }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (!row) throw new NotFoundException("We couldn't find that business.");
    return { mode: modeOf(row.meta) };
  }

  async setMode(businessId: string, raw: unknown): Promise<{ mode: ScreenMode; name: string }> {
    const mode = asInput(() => parseMode(raw));
    const [row] = await db
      .update(businesses)
      .set({
        // Only this key changes; the rest of meta stays.
        meta: sql`coalesce(${businesses.meta}, '{}'::jsonb) || ${JSON.stringify({ [MODE_KEY]: mode })}::jsonb
          || case when ${mode} = 'tablet' and coalesce(${businesses.meta}->>${MODE_KEY}, '') <> 'tablet'
               then ${JSON.stringify({ [MODE_SINCE_KEY]: new Date().toISOString() })}::jsonb else '{}'::jsonb end`,
        updated_at: new Date(),
      })
      .where(eq(businesses.id, businessId))
      .returning({ name: businesses.name });
    if (!row) throw new NotFoundException("We couldn't find that business.");
    const actor = getTenant();
    await db
      .insert(platformAuditLogs)
      .values({
        actor_user_id: actor?.userId ?? null,
        actor_username: actor?.username ?? null,
        action: "business.update",
        target_type: "business",
        target_id: businessId,
        target_label: row.name,
        business_id: businessId,
        metadata: { changes: { order_screen: mode } } as any,
      })
      .catch(() => undefined); // auditing never stops the change
    return { mode, name: row.name };
  }

  // ── Owner: tablet sections ──────────────────────────────────────────────────

  /** Kitchen and barista staff of this branch (the people a tablet can have). */
  private async screenStaff(branchId: string) {
    const rows = await db
      .select({ id: users.id, role: users.role, first: users.first_name, last: users.last_name, name: users.name, username: users.username, active: users.is_active })
      .from(users)
      .where(and(eq(users.branch_id, branchId), inArray(users.role, SCREEN_ROLES)));
    return rows.map((u) => ({
      id: u.id,
      role: u.role,
      name: `${u.first || ""} ${u.last || ""}`.trim() || u.name || u.username,
      active: u.active !== false,
    }));
  }

  async setup() {
    this.assertManager();
    const branchId = requireBranchId();
    const [mode, screens, staff] = await Promise.all([
      businessMode(requireBusinessId()),
      branchScreens(branchId),
      this.screenStaff(branchId),
    ]);
    return { mode, screens, staff };
  }

  async saveScreens(body: unknown) {
    this.assertManager();
    if ((await businessMode(requireBusinessId())) !== "tablet") {
      throw new ForbiddenException("Tablets are not turned on for this business. Ask the platform admin.");
    }
    const branchId = requireBranchId();
    const staff = await this.screenStaff(branchId);
    const clean = asInput(() =>
      cleanScreens(body, new Set(staff.map((s) => s.id)), () => randomUUID().slice(0, 8)),
    );
    const screens = withSince(clean, await branchScreens(branchId), new Date());
    await this.settings.setSystemSetting(SCREENS_KEY, serializeScreens(screens));
    // Tablets and tills pick up the change at once.
    this.gateway.server?.to(`branch:${branchId}`).emit("screens_changed", {});
    return { screens };
  }

  // ── The tablet ──────────────────────────────────────────────────────────────

  /** Which tablet the caller looks at: their own, or (owner/manager) any. */
  private async pickScreen(wanted?: string, strict = true): Promise<{ screen: Screen | null; screens: Screen[] }> {
    const t = getTenant();
    const branchId = requireBranchId();
    if ((await businessMode(requireBusinessId())) !== "tablet") {
      throw new ForbiddenException("Tablets are not turned on for this business. Ask the platform admin.");
    }
    const screens = await matchingScreens(branchId);
    const role = normalizeRole(t?.role ?? "");
    if (this.isOwner() || role === "admin") {
      return { screen: screens.find((s) => s.id === wanted) ?? screens[0] ?? null, screens };
    }
    const mine = screens.find((s) => !!t?.userId && s.people.includes(t.userId)) ?? null;
    // Moved to another tablet: a tap saved for the old one must not land here.
    if (strict && wanted && mine && mine.id !== wanted) throw new ForbiddenException("You are on another tablet now.");
    return { screen: mine, screens: mine ? [mine] : [] };
  }

  /** Orders of the last hours that have items in these sections, newest last. */
  private async loadRows(branchId: string, orderId?: string, tx: Pick<typeof db, "execute"> = db): Promise<ScreenOrderRow[]> {
    const since = new Date(Date.now() - LOOK_BACK_HOURS * 3600_000).toISOString();
    const res = await tx.execute(sql`
      select o.id, o.order_number, o.table_number, o.type, o.source, o.notes, o.status, o.meta,
             to_char(o.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at,
             ${personName} as waiter_name,
             coalesce((
               select json_agg(json_build_object(
                 'id', oi.id,
                 'menu_item_id', oi.menu_item_id,
                 'name', coalesce(mi.name, 'Item'),
                 'quantity', oi.quantity,
                 'note', nullif(btrim(oi.note), ''),
                 'section', coalesce(nullif(btrim(oi.main_category), ''), nullif(btrim(mi.main_category), ''), mi.category, 'other'),
                 'created_at', to_char(oi.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
               ) order by oi.created_at, oi.id)
               from order_items oi
               left join menu_items mi on mi.id = oi.menu_item_id
               where oi.order_id = o.id and oi.quantity > 0
             ), '[]'::json) as items,
             coalesce((
               select json_agg(json_build_object(
                 'at', to_char(a.added_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                 'items', a.items
               ) order by a.added_at, a.id)
               from order_item_additions a
               where a.order_id = o.id
                 and jsonb_typeof(a.items) = 'array'
                 and not coalesce(a.items @> '[{"on_paper": true}]'::jsonb, false)
             ), '[]'::json) as additions
      from orders o
      left join users u on u.id = o.waiter_id
      where o.branch_id = ${branchId}
        and o.status <> 'cancelled'
        ${orderId ? sql`and o.id = ${orderId}` : sql`and o.created_at >= ${since}::timestamp`}
      order by o.created_at desc
      limit 400
    `);
    return rowsOf<ScreenOrderRow>(res).reverse();
  }

  /** Everything one tablet shows. */
  async mine(wanted?: string) {
    // Showing the orders: a tablet person always gets their own tablet, even if
    // this device still remembers a tablet a manager picked here before.
    const { screen, screens } = await this.pickScreen(wanted, false);
    if (!screen) return { screen: null, screens: screens.map(({ id, name }) => ({ id, name })), orders: [] as ScreenOrder[] };
    const rows = await this.loadRows(requireBranchId());
    const now = Date.now();
    const modeSince = await modeSinceMs(requireBusinessId());
    const orders = rows.flatMap((r) => {
      const v = screenView(r, screen);
      if (!v) return [];
      // Settled by the till and never touched here: not work for the kitchen.
      // (Counted from the newest item: food added late is still work.)
      const newest = Math.max(...[r.created_at, ...v.items.map((i) => i.created_at)].map((d) => Date.parse(d ?? "") || 0));
      if (r.status === "done" && v.status !== "ready" && now - newest > FINISHED_MS) return [];
      if (Date.parse(r.created_at ?? "") < modeSince) return [];
      // Ready long ago: off the screen.
      if (v.status === "ready" && v.ready_at && now - Date.parse(v.ready_at) > READY_SHOWN_MS) return [];
      return [v];
    });
    return {
      screen: { id: screen.id, name: screen.name, sections: screen.sections, hide_after: screen.hide_after ?? 0 },
      screens: screens.map(({ id, name }) => ({ id, name })),
      orders,
      server_time: new Date().toISOString(),
    };
  }

  /** Start / Ready / Undo on one order. */
  async mark(orderId: string, body: { screen_id?: unknown; status?: unknown; items?: unknown }) {
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) throw new BadRequestException("We couldn't find that order.");
    const to = asInput(() => parseStatus(body?.status));
    // What was on the card when it was tapped (a tap may arrive much later).
    const saw = body?.items ? cleanCounts(body.items) : undefined;
    const { screen } = await this.pickScreen(typeof body?.screen_id === "string" ? body.screen_id : undefined);
    if (!screen) throw new ForbiddenException("You are not on a tablet. Ask your manager.");
    const branchId = requireBranchId();

    const result = await db.transaction(async (tx) => {
      // One tap at a time per order, so two tablets never undo each other.
      await tx.execute(sql`select id from orders where id = ${orderId} and branch_id = ${branchId} for update`);
      const [row] = await this.loadRows(branchId, orderId, tx);
      if (!row) throw new NotFoundException("We couldn't find that order.");
      const view = screenView(row, screen);
      if (!view) throw new BadRequestException("This order has nothing for this tablet.");
      const mark = nextMark(markOf(row.meta, screen.id), to, view, new Date(), saw);
      if (mark) mark.paper = onPaper(row.meta);
      // The row is locked (above), so writing the whole meta back is safe.
      const meta: Record<string, unknown> = { ...((row.meta as Record<string, unknown> | null) ?? {}) };
      const old = meta.screens;
      const marks: Record<string, unknown> = old && typeof old === "object" && !Array.isArray(old) ? { ...(old as Record<string, unknown>) } : {};
      if (mark) marks[screen.id] = mark;
      else delete marks[screen.id];
      meta.screens = marks;
      // The guest's tracker moves on to "In the kitchen".
      if (to !== "new" && !meta.printed_at) meta.printed_at = new Date().toISOString();
      await tx.execute(sql`
        update orders set meta = ${JSON.stringify(meta)}::json, updated_at = now()
        where id = ${orderId} and branch_id = ${branchId}
      `);
      return { view, mark };
    });

    // Other tablets of the branch and the waiter's screen update at once.
    const payload = { order_id: orderId, screen_id: screen.id, screen_name: screen.name, status: to };
    this.gateway.server?.to(`branch:${branchId}`).emit("screen_update", payload);
    if (to === "ready" && result.view.status !== "ready") await this.tellWaiter(branchId, orderId, screen, result.view);
    return { status: to };
  }

  /** "Ready" → the order's waiter gets an alert on the screen and the phone. */
  private async tellWaiter(branchId: string, orderId: string, screen: Screen, view: ScreenOrder) {
    const [o] = await db.execute(sql`select waiter_id from orders where id = ${orderId}`).then((r) => rowsOf<{ waiter_id: string | null }>(r));
    // Whole sentences with holes, so the phone gets them in Amharic (alerts.ts).
    const title = view.order_number != null ? `Order #${view.order_number} is ready` : "An order is ready";
    const body =
      view.table_number != null
        ? `Table ${view.table_number} · ${screen.name}`
        : view.no_table
          ? `No table · ${screen.name}`
          : `Takeaway · ${screen.name}`;
    this.gateway.server?.to(`branch:${branchId}`).emit("order_ready", {
      order_id: orderId,
      order_number: view.order_number,
      table_number: view.table_number,
      waiter_id: o?.waiter_id ?? null,
      screen_name: screen.name,
    });
    // No waiter on the order (guest's QR, takeaway): the cashiers are told.
    this.staffPush.orderReady(branchId, o?.waiter_id ?? null, {
      kind: "order_ready",
      title,
      body,
      tag: `ready:${orderId}:${screen.id}`,
      keepMinutes: 30,
    });
  }
}
