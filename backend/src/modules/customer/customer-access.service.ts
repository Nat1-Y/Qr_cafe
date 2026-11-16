import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { diningTables } from "../../db/tables/dining-tables.table";
import { branches } from "../../db/tables/branches.table";
import { businesses } from "../../db/tables/businesses.table";
import { users } from "../../db/tables/users.table";
import { systemSettings } from "../../db/tables/system-settings.table";
import { isWellFormedToken } from "../../common/qr/qr-token";
import {
  QR_SETTING_KEYS,
  QrSettings,
  isWithinOrderingHours,
  parseQrSettings,
} from "../../common/qr/qr-settings";
import { runWithTenant } from "../../common/tenant/tenant-context";
import { DEFAULT_BUSINESS_TIMEZONE } from "../../common/time/branch-timezone";
import { isUuid } from "./customer.validation";

/** The café a guest scanned: everything a guest request needs about it. */
export interface CafeAccess {
  branchId: string;
  businessId: string;
  branchName: string;
  phone: string | null;
  currency: string;
  timezone: string;
  logoUrl: string | null;
}

/** The table the guest picked, with the waiter who looks after it. */
export interface TableAccess extends CafeAccess {
  tableId: string;
  tableNumber: number;
  label: string | null;
  /** The waiter assigned to this table (active staff only), or null. */
  assignedWaiterId: string | null;
  assignedWaiterName: string | null;
}

/** A table as the guest's "Which table are you at?" screen shows it. */
export interface GuestTable {
  id: string;
  number: number;
  label: string | null;
}

/**
 * not_available: QR ordering is off or there's no table to pick;
 * no_payment: no way to pay online is switched on (guests must pay first);
 * closed_now: outside the café's ordering hours.
 */
export type ClosedReason = "not_available" | "no_payment" | "closed_now";

export interface OrderingState {
  open: boolean;
  reason: ClosedReason | null;
}

export const QR_NOT_FOUND_MESSAGE =
  "This QR code isn't working. Please ask a member of staff for help.";

export const TABLE_UNAVAILABLE_MESSAGE =
  "That table can't take orders from a phone right now. Please choose your table again, or ask a member of staff.";

function logoFrom(...metas: unknown[]): string | null {
  for (const m of metas) {
    const url = (m as { logo_url?: unknown } | null)?.logo_url;
    if (typeof url === "string" && /^(https?:\/\/|\/)/.test(url)) return url;
  }
  return null;
}

/** How staff names show elsewhere: first + last, else name, else username. */
function staffName(u: { first_name: string | null; last_name: string | null; name: string; username: string | null }): string {
  const composed = [u.first_name, u.last_name].filter(Boolean).join(" ").trim();
  return composed || u.name || u.username || "";
}

function minutesNowIn(timeZone: string, now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

/**
 * Resolves the café's QR token to its branch — the ONLY way a public request
 * gets a tenant. The lookup is deliberately not tenant-scoped (the token is
 * what picks the tenant); everything after it runs inside that branch's context.
 */
@Injectable()
export class CustomerAccessService {
  async resolve(token: string): Promise<CafeAccess> {
    if (!isWellFormedToken(token)) throw new NotFoundException(QR_NOT_FOUND_MESSAGE);

    const [row] = await db
      .select({ branch: branches, business: businesses })
      .from(branches)
      .innerJoin(businesses, eq(branches.business_id, businesses.id))
      .where(
        and(
          eq(branches.qr_token, token),
          eq(branches.is_active, true),
          isNull(branches.deleted_at),
          eq(businesses.is_active, true),
        ),
      )
      .limit(1);
    if (!row) throw new NotFoundException(QR_NOT_FOUND_MESSAGE);

    return {
      branchId: row.branch.id,
      businessId: row.branch.business_id,
      branchName: row.branch.name,
      phone: row.branch.phone ?? null,
      currency: row.branch.currency || "ETB",
      timezone: row.branch.timezone || DEFAULT_BUSINESS_TIMEZONE,
      logoUrl: logoFrom(row.branch.meta, row.business.meta),
    };
  }

  /** The tables guests can pick, lowest number first. */
  async tables(cafe: CafeAccess): Promise<GuestTable[]> {
    const rows = await db
      .select({ id: diningTables.id, number: diningTables.table_number, label: diningTables.label })
      .from(diningTables)
      .where(and(eq(diningTables.branch_id, cafe.branchId), eq(diningTables.qr_enabled, true)))
      .orderBy(asc(diningTables.table_number));
    return rows.map((r) => ({ id: r.id, number: r.number, label: r.label ?? null }));
  }

  /**
   * The table a guest picked. Must be one of this café's tables that guests
   * can pick; anything else is a friendly 409 the app answers by asking for
   * the table again.
   */
  async table(cafe: CafeAccess, tableId: unknown): Promise<TableAccess> {
    const unavailable = () =>
      new ConflictException({ statusCode: 409, code: "table_unavailable", message: TABLE_UNAVAILABLE_MESSAGE });
    if (!isUuid(tableId)) throw unavailable();

    const [row] = await db
      .select({ table: diningTables, waiter: users })
      .from(diningTables)
      .leftJoin(
        users,
        and(
          eq(diningTables.assigned_waiter_id, users.id),
          eq(users.branch_id, diningTables.branch_id),
          eq(users.is_active, true),
        ),
      )
      .where(and(eq(diningTables.id, tableId), eq(diningTables.branch_id, cafe.branchId)))
      .limit(1);
    if (!row || !row.table.qr_enabled) throw unavailable();

    return {
      ...cafe,
      tableId: row.table.id,
      tableNumber: row.table.table_number,
      label: row.table.label ?? null,
      assignedWaiterId: row.waiter?.id ?? null,
      assignedWaiterName: row.waiter ? staffName(row.waiter) : null,
    };
  }

  /**
   * An old per-table QR card (/t/<token>): the café it belongs to and the
   * table to pre-pick, so cards printed before the café-wide code keep working.
   */
  async fromTableCard(token: string): Promise<{ cafeToken: string; tableId: string }> {
    if (!isWellFormedToken(token)) throw new NotFoundException(QR_NOT_FOUND_MESSAGE);
    const [row] = await db
      .select({ cafeToken: branches.qr_token, tableId: diningTables.id })
      .from(diningTables)
      .innerJoin(branches, eq(diningTables.branch_id, branches.id))
      .innerJoin(businesses, eq(diningTables.business_id, businesses.id))
      .where(
        and(
          eq(diningTables.qr_token, token),
          eq(branches.is_active, true),
          isNull(branches.deleted_at),
          eq(businesses.is_active, true),
        ),
      )
      .limit(1);
    if (!row) throw new NotFoundException(QR_NOT_FOUND_MESSAGE);
    return row;
  }

  /** Run `fn` inside the café's branch context (no user, no role). */
  run<T>(cafe: CafeAccess, fn: () => Promise<T>): Promise<T> {
    return runWithTenant(
      {
        businessId: cafe.businessId,
        branchId: cafe.branchId,
        scope: "branch",
        userId: null,
        username: null,
        role: null,
      },
      fn,
    );
  }

  async settings(branchId: string): Promise<QrSettings> {
    const rows = await db
      .select({ key: systemSettings.key, value: systemSettings.value })
      .from(systemSettings)
      .where(
        and(
          eq(systemSettings.branch_id, branchId),
          inArray(systemSettings.key, Object.values(QR_SETTING_KEYS)),
        ),
      );
    const map: Record<string, string> = {};
    for (const r of rows) map[r.key] = r.value;
    return parseQrSettings(map);
  }

  /**
   * Open when the owner turned ordering on, there's a table to pick, guests
   * have a way to pay online (they always pay before ordering), and it's
   * within hours.
   */
  orderingState(
    cafe: CafeAccess,
    settings: QrSettings,
    tableCount: number,
    canPay: boolean,
    now = new Date(),
  ): OrderingState {
    if (!settings.enabled || tableCount === 0) return { open: false, reason: "not_available" };
    if (!canPay) return { open: false, reason: "no_payment" };
    if (!isWithinOrderingHours(settings.orderingHours, minutesNowIn(cafe.timezone, now))) {
      return { open: false, reason: "closed_now" };
    }
    return { open: true, reason: null };
  }
}
