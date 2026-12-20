import { Injectable, Logger } from "@nestjs/common";
import { createHash, randomBytes } from "crypto";
import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { telegramLinkCodes, telegramLinks, telegramSent } from "../../db/tables/telegram.table";
import { users } from "../../db/tables/users.table";
import { businesses } from "../../db/tables/businesses.table";
import { runWithTenant } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { isFloorRole, normalizeRole } from "../../common/permissions/roles";
import { RolePermissionsService } from "../role-permissions/role-permissions.service";
import { ALERT_BY_ID, alertOn, type AlertId, type LinkKind } from "./telegram-alerts";
import { asLang, type Lang } from "./telegram-types";
import type { TelegramChat, TelegramUser } from "./telegram-api";

export type LinkRow = typeof telegramLinks.$inferSelect;

const CODE_TTL_MS = 60 * 60_000;
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export interface Person {
  id: string;
  name: string;
  role: string;
  isActive: boolean;
  businessId: string | null;
  branchId: string | null;
  /** Owner of the business (all-access role, or the business's owner account). */
  isOwner: boolean;
}

export type RedeemResult =
  | { ok: true; link: LinkRow; created: boolean }
  | { ok: false; reason: "bad_code" | "needs_private" | "needs_group" };

/**
 * Who is connected to Telegram, and who gets which message.
 *
 * People only get what they could see in the dashboard: the owner gets
 * everything; a manager gets an alert only when their role may read that
 * part (reports, stock, expenses, devices…). Floor staff (waiters, cashiers,
 * kitchen) never get personal alerts — they use the staff group. This is
 * checked again at every send, so a changed role or a switched-off account
 * stops alerts straight away.
 */
@Injectable()
export class TelegramLinksService {
  private readonly logger = new Logger(TelegramLinksService.name);
  private activeBusinesses: { at: number; ids: Set<string> } | null = null;

  constructor(private readonly permissions: RolePermissionsService) {}

  // ── Codes ────────────────────────────────────────────────────────────────

  async createCode(input: {
    kind: LinkKind;
    businessId: string;
    branchId: string | null;
    userId: string | null;
    createdBy: string | null;
    sections?: string[];
  }): Promise<{ code: string; expiresAt: Date }> {
    // Base64url: only the characters a t.me start link allows.
    const code = randomBytes(12).toString("base64url");
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    await db.insert(telegramLinkCodes).values({
      code_hash: sha256(code),
      business_id: input.businessId,
      branch_id: input.branchId,
      user_id: input.userId,
      kind: input.kind,
      created_by: input.createdBy,
      expires_at: expiresAt,
    });
    // Old codes are useless; clear them now and then.
    await db.delete(telegramLinkCodes).where(lt(telegramLinkCodes.expires_at, new Date(Date.now() - CODE_TTL_MS)));
    return { code, expiresAt };
  }

  /** /start CODE from Telegram: connect this chat. A code works once. */
  async redeem(code: string, chat: TelegramChat, from: TelegramUser | undefined): Promise<RedeemResult> {
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(code)) return { ok: false, reason: "bad_code" };
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(telegramLinkCodes)
        .where(
          and(
            eq(telegramLinkCodes.code_hash, sha256(code)),
            isNull(telegramLinkCodes.used_at),
            gt(telegramLinkCodes.expires_at, new Date()),
          ),
        )
        .for("update")
        .limit(1);
      if (!row) return { ok: false as const, reason: "bad_code" as const };
      const kind = row.kind as LinkKind;
      const isPrivate = chat.type === "private";
      const isGroup = chat.type === "group" || chat.type === "supergroup";
      // A wrong-place code is not used up: the person can still open it right.
      if (kind === "person" && !isPrivate) return { ok: false as const, reason: "needs_private" as const };
      if (kind !== "person" && !isGroup) return { ok: false as const, reason: "needs_group" as const };

      await tx.update(telegramLinkCodes).set({ used_at: new Date() }).where(eq(telegramLinkCodes.code_hash, row.code_hash));

      const chatId = String(chat.id);
      const title = chatTitle(chat, from);
      const now = new Date();

      if (kind === "person") {
        const [existing] = await tx.select().from(telegramLinks).where(eq(telegramLinks.user_id, row.user_id!)).limit(1);
        if (existing) {
          const [link] = await tx
            .update(telegramLinks)
            .set({
              business_id: row.business_id,
              branch_id: row.branch_id,
              chat_id: chatId,
              chat_type: chat.type,
              chat_title: title,
              is_active: true,
              last_error: null,
              linked_by: row.created_by,
              // Alerts start from now: nothing older is sent to a fresh link.
              created_at: now,
              updated_at: now,
            })
            .where(eq(telegramLinks.id, existing.id))
            .returning();
          this.forgetActive();
          return { ok: true as const, link, created: false };
        }
        const [link] = await tx
          .insert(telegramLinks)
          .values({
            business_id: row.business_id,
            branch_id: row.branch_id,
            user_id: row.user_id,
            kind,
            chat_id: chatId,
            chat_type: chat.type,
            chat_title: title,
            // Amharic first, like the rest of the system; each chat can switch to English.
            language: "am",
            linked_by: row.created_by,
          })
          .returning();
        this.forgetActive();
        return { ok: true as const, link, created: true };
      }

      // A group: one link per group, branch and kind.
      const [existing] = await tx
        .select()
        .from(telegramLinks)
        .where(
          and(
            eq(telegramLinks.chat_id, chatId),
            eq(telegramLinks.kind, kind),
            row.branch_id ? eq(telegramLinks.branch_id, row.branch_id) : isNull(telegramLinks.branch_id),
          ),
        )
        .limit(1);
      if (existing) {
        const [link] = await tx
          .update(telegramLinks)
          .set({ chat_title: title, chat_type: chat.type, is_active: true, last_error: null, created_at: now, updated_at: now })
          .where(eq(telegramLinks.id, existing.id))
          .returning();
        this.forgetActive();
        return { ok: true as const, link, created: false };
      }
      const [link] = await tx
        .insert(telegramLinks)
        .values({
          business_id: row.business_id,
          branch_id: row.branch_id,
          kind,
          chat_id: chatId,
          chat_type: chat.type,
          chat_title: title,
          language: "am",
          linked_by: row.created_by,
        })
        .returning();
      this.forgetActive();
      return { ok: true as const, link, created: true };
    });
  }

  // ── Links ────────────────────────────────────────────────────────────────

  async byId(id: string): Promise<LinkRow | null> {
    const [row] = await db.select().from(telegramLinks).where(eq(telegramLinks.id, id)).limit(1);
    return row ?? null;
  }

  /** Active links for one chat (newest first). */
  async forChat(chatId: string): Promise<LinkRow[]> {
    const rows = await db
      .select()
      .from(telegramLinks)
      .where(and(eq(telegramLinks.chat_id, chatId), eq(telegramLinks.is_active, true)));
    return rows.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
  }

  /** Every link of a business (the dashboard filters what each person sees). */
  async forBusiness(businessId: string): Promise<LinkRow[]> {
    return db.select().from(telegramLinks).where(eq(telegramLinks.business_id, businessId));
  }

  async update(id: string, patch: Partial<Pick<LinkRow, "alerts" | "language" | "is_active" | "last_error">>) {
    const [row] = await db
      .update(telegramLinks)
      .set({ ...patch, updated_at: new Date() })
      .where(eq(telegramLinks.id, id))
      .returning();
    this.forgetActive();
    return row ?? null;
  }

  async remove(id: string) {
    await db.delete(telegramLinks).where(eq(telegramLinks.id, id));
    this.forgetActive();
  }

  /** Stop sending to a chat we can no longer reach (blocked, removed from group). */
  async markGone(chatId: string, why: string) {
    await db
      .update(telegramLinks)
      .set({ is_active: false, last_error: why, updated_at: new Date() })
      .where(eq(telegramLinks.chat_id, chatId));
    this.forgetActive();
  }

  /** A group became a supergroup: Telegram gave it a new id. */
  async migrateChat(oldId: string, newId: string) {
    await db
      .update(telegramLinks)
      .set({ chat_id: newId, chat_type: "supergroup", updated_at: new Date() })
      .where(eq(telegramLinks.chat_id, oldId));
  }

  async touch(linkId: string) {
    await db.update(telegramLinks).set({ last_sent_at: new Date() }).where(eq(telegramLinks.id, linkId));
  }

  /** Does this business have any active Telegram chat? Cached; most have none. */
  async businessHasLinks(businessId: string): Promise<boolean> {
    if (!this.activeBusinesses || Date.now() - this.activeBusinesses.at > 30_000) {
      const rows = await db
        .selectDistinct({ id: telegramLinks.business_id })
        .from(telegramLinks)
        .where(eq(telegramLinks.is_active, true));
      this.activeBusinesses = { at: Date.now(), ids: new Set(rows.map((r) => r.id)) };
    }
    return this.activeBusinesses.ids.has(businessId);
  }

  /** Businesses with at least one active chat (the scheduler visits only these). */
  async activeBusinessIds(): Promise<string[]> {
    await this.businessHasLinks("");
    return [...(this.activeBusinesses?.ids ?? [])];
  }

  forgetActive() {
    this.activeBusinesses = null;
  }

  // ── People ───────────────────────────────────────────────────────────────

  async person(userId: string): Promise<Person | null> {
    const [row] = await db
      .select({ user: users, ownerId: businesses.owner_user_id })
      .from(users)
      .leftJoin(businesses, eq(businesses.id, users.business_id))
      .where(eq(users.id, userId))
      .limit(1);
    if (!row) return null;
    const u = row.user;
    const role = normalizeRole(u.role);
    const name = [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.name || u.username || "—";
    return {
      id: u.id,
      name,
      role,
      isActive: u.is_active !== false,
      businessId: u.business_id ?? null,
      branchId: u.branch_id ?? null,
      isOwner: isAllAccessRole(role) || (!!row.ownerId && row.ownerId === u.id),
    };
  }

  /** May this person connect their own Telegram? Owners and managers, not floor staff. */
  canHavePersonalAlerts(p: Person | null): boolean {
    return !!p && p.isActive && (p.isOwner || !isFloorRole(p.role));
  }

  /** Can this person see this part of the dashboard (read)? */
  async personCanRead(p: Person, resource: string, businessId: string, branchId: string | null): Promise<boolean> {
    if (!p.isActive || p.businessId !== businessId) return false;
    if (p.isOwner) return true;
    if (isFloorRole(p.role)) return false;
    const matrix = await runWithTenant(
      { businessId, branchId, scope: "branch", userId: p.id, role: p.role },
      () => this.permissions.getEffective(p.role),
    );
    return matrix[resource]?.read !== false;
  }

  /** May this person get this alert at all (role and permissions)? */
  async personMayGet(p: Person, alert: AlertId, businessId: string, branchId: string | null): Promise<boolean> {
    const def = ALERT_BY_ID.get(alert);
    if (!def || !p.isActive || p.businessId !== businessId) return false;
    if (def.ownerOnly) return p.isOwner;
    if (!this.canHavePersonalAlerts(p)) return false;
    return def.resource ? this.personCanRead(p, def.resource, businessId, branchId) : true;
  }

  /**
   * The chats that should get one alert for one branch: people (the owner's
   * all-branch link, or a link for this branch) and this branch's groups,
   * each with the alert switched on and allowed for them. `happenedAt`
   * leaves out chats connected after the event.
   */
  async recipients(
    businessId: string,
    branchId: string,
    alert: AlertId,
    happenedAt?: Date,
  ): Promise<Array<{ link: LinkRow; lang: Lang; person: Person | null }>> {
    const rows = await db
      .select()
      .from(telegramLinks)
      .where(
        and(
          eq(telegramLinks.business_id, businessId),
          eq(telegramLinks.is_active, true),
          or(eq(telegramLinks.branch_id, branchId), and(isNull(telegramLinks.branch_id), eq(telegramLinks.kind, "person"))),
        ),
      );
    const out: Array<{ link: LinkRow; lang: Lang; person: Person | null }> = [];
    const seenChats = new Set<string>();
    for (const link of rows) {
      const kind = link.kind as LinkKind;
      if (!alertOn(kind, link.alerts as Record<string, unknown>, alert)) continue;
      if (happenedAt && link.created_at.getTime() > happenedAt.getTime()) continue;
      let person: Person | null = null;
      if (kind === "person") {
        if (!link.user_id) continue;
        person = await this.person(link.user_id);
        // A manager's link for another branch never gets here (query above);
        // only an owner may hold a no-branch link.
        if (!person || (!link.branch_id && !person.isOwner)) continue;
        if (!(await this.personMayGet(person, alert, businessId, branchId))) continue;
      }
      // Two accounts on one Telegram: one copy is enough.
      const dedupe = `${link.chat_id}:${kind}`;
      if (seenChats.has(dedupe)) continue;
      seenChats.add(dedupe);
      out.push({ link, lang: asLang(link.language), person });
    }
    return out;
  }

  /**
   * One person's own chats that should get this alert (for messages about
   * them, like "your request was approved"). Branch links for other
   * branches are left out.
   */
  async personRecipients(
    businessId: string,
    branchId: string | null,
    userId: string,
    alert: AlertId,
  ): Promise<Array<{ link: LinkRow; lang: Lang; person: Person }>> {
    const person = await this.person(userId);
    if (!person || !(await this.personMayGet(person, alert, businessId, branchId))) return [];
    const rows = await db
      .select()
      .from(telegramLinks)
      .where(
        and(
          eq(telegramLinks.business_id, businessId),
          eq(telegramLinks.is_active, true),
          eq(telegramLinks.kind, "person"),
          eq(telegramLinks.user_id, userId),
        ),
      );
    const out: Array<{ link: LinkRow; lang: Lang; person: Person }> = [];
    const seen = new Set<string>();
    for (const link of rows) {
      if (link.branch_id && branchId && link.branch_id !== branchId) continue;
      if (!alertOn("person", link.alerts as Record<string, unknown>, alert)) continue;
      if (seen.has(link.chat_id)) continue;
      seen.add(link.chat_id);
      out.push({ link, lang: asLang(link.language), person });
    }
    return out;
  }

  // ── "Sent once" log ──────────────────────────────────────────────────────

  /**
   * Claim an alert. True only for the first caller — so the alert is sent
   * once, even after a restart, a repeated till sync or with two servers.
   */
  async claim(key: string, businessId: string | null, branchId: string | null): Promise<boolean> {
    const rows = await db
      .insert(telegramSent)
      .values({ key: key.slice(0, 200), business_id: businessId, branch_id: branchId })
      .onConflictDoNothing()
      .returning({ key: telegramSent.key });
    return rows.length > 0;
  }

  async wasClaimed(key: string): Promise<boolean> {
    const [row] = await db.select({ key: telegramSent.key }).from(telegramSent).where(eq(telegramSent.key, key.slice(0, 200))).limit(1);
    return !!row;
  }

  /** The newest claimed key that starts with `prefix` (device offline spells). */
  async latestClaim(prefix: string): Promise<string | null> {
    const [row] = await db
      .select({ key: telegramSent.key })
      .from(telegramSent)
      .where(sql`${telegramSent.key} like ${prefix.replace(/[%_\\]/g, (c) => `\\${c}`) + "%"}`)
      .orderBy(sql`${telegramSent.created_at} desc`)
      .limit(1);
    return row?.key ?? null;
  }

  /** Forget old "sent" entries and used codes. */
  async cleanup(olderThanDays = 45) {
    const cutoff = new Date(Date.now() - olderThanDays * 86_400_000);
    await db.delete(telegramSent).where(lt(telegramSent.created_at, cutoff));
    await db.delete(telegramLinkCodes).where(lt(telegramLinkCodes.expires_at, new Date(Date.now() - CODE_TTL_MS)));
  }
}

function chatTitle(chat: TelegramChat, from?: TelegramUser): string {
  if (chat.title) return chat.title.slice(0, 200);
  const name = [chat.first_name ?? from?.first_name, chat.last_name ?? from?.last_name].filter(Boolean).join(" ");
  const handle = chat.username ?? from?.username;
  return (name || (handle ? `@${handle}` : "Telegram")).slice(0, 200);
}
