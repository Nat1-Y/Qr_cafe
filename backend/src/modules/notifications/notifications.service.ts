import { Injectable } from "@nestjs/common";
import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { notifications } from "../../db/tables/notifications.table";
import { users } from "../../db/tables/users.table";
import { businesses } from "../../db/tables/businesses.table";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { normalizeRole } from "../../common/permissions/roles";
import { WebPushService } from "../web-push/web-push.service";
import { NotificationsGateway } from "./notifications.gateway";

export type NotificationKind = "buying" | "housekeeping" | "transfer" | "profit" | "debts" | "fine" | "expense" | "cash_in";

export interface NewNotification {
  businessId: string | null;
  branchId: string | null;
  kind: NotificationKind;
  title: string;
  body?: string | null;
  link?: string | null;
  /** The same key never reaches the same person twice. */
  key: string;
  /** How long a phone with no internet can still get it (default 3 days). */
  keepMinutes?: number;
}

/** A person at a branch, for choosing who gets an alert. */
export interface StaffMember {
  id: string;
  name: string;
  role: string;
  isOwner: boolean;
}

/** What the web app gets. */
export interface NotificationDto {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  created_at: string;
  read: boolean;
}

const LIST_LIMIT = 40;
const KEEP_DAYS = 60;

function toDto(r: typeof notifications.$inferSelect): NotificationDto {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    body: r.body ?? null,
    link: r.link ?? null,
    created_at: r.created_at.toISOString(),
    read: !!r.read_at,
  };
}

export function personName(u: { first_name?: string | null; last_name?: string | null; name?: string | null; username?: string | null }) {
  return [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.name || u.username || "Someone";
}

/** Saves in-app alerts (one row per person) and pushes them to open screens. */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly gateway: NotificationsGateway,
    private readonly phones: WebPushService,
  ) {}

  /** Give one alert to these people. Returns how many got it for the first time. */
  async push(userIds: Iterable<string | null | undefined>, n: NewNotification): Promise<number> {
    const ids = [...new Set([...userIds].filter((x): x is string => !!x))];
    if (!ids.length) return 0;
    const rows = await db
      .insert(notifications)
      .values(
        ids.map((user_id) => ({
          business_id: n.businessId,
          branch_id: n.branchId,
          user_id,
          kind: n.kind,
          title: n.title.slice(0, 200),
          body: n.body ? n.body.slice(0, 2000) : null,
          link: n.link ? n.link.slice(0, 300) : null,
          key: n.key.slice(0, 200),
        })),
      )
      .onConflictDoNothing()
      .returning();
    for (const r of rows) this.gateway.toUser(r.user_id, toDto(r));
    // Their phones too, for when the web app is closed.
    if (rows.length) {
      this.phones.send(
        rows.map((r) => r.user_id),
        { kind: n.kind, title: rows[0].title, body: rows[0].body, link: rows[0].link, tag: n.key, keepMinutes: n.keepMinutes },
      );
    }
    return rows.length;
  }

  /** A person's newest alerts and how many are not read. */
  async list(userId: string) {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.user_id, userId))
      .orderBy(desc(notifications.created_at))
      .limit(LIST_LIMIT);
    const [c] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.user_id, userId), isNull(notifications.read_at)));
    return { notifications: rows.map(toDto), unread: Number(c?.n ?? 0) };
  }

  /** Mark some (or all) of a person's alerts as read. */
  async markRead(userId: string, ids?: unknown) {
    const list = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)) : null;
    if (list && !list.length) return;
    await db
      .update(notifications)
      .set({ read_at: new Date() })
      .where(
        and(
          eq(notifications.user_id, userId),
          isNull(notifications.read_at),
          ...(list ? [inArray(notifications.id, list)] : []),
        ),
      );
    this.gateway.readOnOtherScreens(userId, list ?? "all");
  }

  async cleanup() {
    await db.delete(notifications).where(lt(notifications.created_at, new Date(Date.now() - KEEP_DAYS * 86_400_000)));
  }

  /**
   * Everyone who works at this branch: its staff, plus the owner and other
   * business-wide accounts. Switched-off accounts are left out.
   */
  async staffOf(businessId: string, branchId: string): Promise<StaffMember[]> {
    const [biz] = await db
      .select({ owner: businesses.owner_user_id })
      .from(businesses)
      .where(eq(businesses.id, businessId))
      .limit(1);
    const rows = await db
      .select({
        id: users.id,
        role: users.role,
        first_name: users.first_name,
        last_name: users.last_name,
        name: users.name,
        username: users.username,
        is_active: users.is_active,
      })
      .from(users)
      .where(and(eq(users.business_id, businessId), or(eq(users.branch_id, branchId), isNull(users.branch_id))));
    return rows
      .filter((u) => u.is_active !== false)
      .map((u) => {
        const role = normalizeRole(u.role);
        return { id: u.id, name: personName(u), role, isOwner: isAllAccessRole(role) || (!!biz?.owner && biz.owner === u.id) };
      });
  }
}
