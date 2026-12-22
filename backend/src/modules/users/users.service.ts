import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import db from "../../db/drizzle";
import { users } from "../../db/tables/users.table";
import { stockLocations } from "../../db/tables/stock-locations.table";
import { storeIdsFromMeta } from "../../common/permissions/storekeeper";
import { cleanStorekeeperPages, storekeeperPagesFromMeta } from "../../common/permissions/role-rules";
import { cleanSections, isCashier } from "../../common/permissions/cashier-sections";
import { hash, compare } from "bcryptjs";
import { emitCreated, emitDeleted, emitUpdated } from "../sync/sync-emit.util";
import {
  currentBranchId,
  requireBranchId,
  requireBusinessId,
} from "../../common/tenant/tenant-context";
import { assertCanManageAccount, branchStaffRole, normalizeRole, sameRoleNames } from "../../common/permissions/roles";

// Cashiers have sign-in pages of their own (/cashier, the till), not a sign-in
// QR code. Waiters get one too, but theirs opens the waiter app (/waiter).
const CASHIER_ROLES = new Set(["cashier", "cafe_cashier"]);
const WAITER_ROLES = new Set(["cafe_waiter", "waiter"]);

@Injectable()
export class UsersService {
  async syncBulk(items: any[]) {
    if (!items || items.length === 0) return {};

    const saltRounds = parseInt(process.env.BCRYPT_SALT_ROUNDS || "10", 10);
    // Tenancy is derived from the device token (the sync caller), never the
    // client payload, so synced staff are scoped to the device's branch.
    const businessId = requireBusinessId();
    const branchId = requireBranchId();
    const updatedIds: string[] = [];
    const createdRows: Array<typeof users.$inferSelect> = [];

    await db.transaction(async (tx) => {
      for (const item of items) {
        const [existing] = item.id
          ? await tx
              .select({ id: users.id, branch_id: users.branch_id, role: users.role })
              .from(users)
              .where(eq(users.id, item.id))
              .limit(1)
          : [];
        // Owner and platform roles are never given out from a branch.
        const role = item.role ? branchStaffRole(item.role) : undefined;

        if (existing) {
          // Only this branch's own staff. An id from another branch or business
          // (or an owner, who has no branch) must never be changed from here.
          if (existing.branch_id !== branchId) {
            throw new ForbiddenException("This person is not in your branch.");
          }
          assertCanManageAccount(existing);
          const updates: any = {
            updated_at: new Date(),
            is_active: item.is_active === 1 || item.is_active === true,
          };
          if (item.name) updates.name = item.name;
          if (item.first_name) updates.first_name = item.first_name;
          if (item.last_name) updates.last_name = item.last_name;
          if (item.phone) updates.phone = item.phone;
          if (role) updates.role = role;
          if (item.username) updates.username = item.username;
          if (item.password) updates.password_hash = await hash(item.password, saltRounds);
          if (item.pin) {
            updates.pin_hash = await hash(String(item.pin), saltRounds);
            // A new PIN is also the password (see register()).
            if (!updates.password_hash) updates.password_hash = updates.pin_hash;
          }

          await tx
            .update(users)
            .set(updates)
            .where(and(eq(users.id, item.id), eq(users.branch_id, branchId)));
          updatedIds.push(item.id);
        } else {
          // PIN-only staff are valid. With neither a password nor a PIN the
          // account gets a random password nobody knows: it can't be used
          // until a manager sets a real one. There is no shared default.
          const pin_hash = item.pin ? await hash(String(item.pin), saltRounds) : null;
          // A PIN-only account gets its PIN as its password too (see register()).
          const password_hash =
            item.password || !pin_hash
              ? await hash(item.password ? String(item.password) : randomBytes(24).toString("hex"), saltRounds)
              : pin_hash;
          const [created] = await tx
            .insert(users)
            .values({
              ...(item.id ? { id: item.id } : {}),
              business_id: businessId,
              branch_id: branchId,
              username: item.username || `user_${Date.now()}`,
              name: item.name || item.full_name || item.username || "Staff",
              password_hash,
              pin_hash,
              role: role ?? "employee",
              first_name: item.first_name || null,
              last_name: item.last_name || null,
              phone: item.phone || null,
              is_active: item.is_active === 1 || item.is_active === true,
            })
            .returning();
          createdRows.push(created);
        }
      }
    });

    for (const id of updatedIds) {
      const [updated] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (updated) await emitUpdated(db, "user", "USER_UPDATED", updated as any);
    }
    for (const row of createdRows) {
      await emitCreated(db, "user", "USER_CREATED", row as any);
    }

    return {};
  }
  async findAll(params?: { role?: string; is_active?: boolean }) {
    let query = db
      .select({
        id: users.id,
        username: users.username,
        name: users.name,
        role: users.role,
        role_id: users.role_id,
        first_name: users.first_name,
        last_name: users.last_name,
        phone: users.phone,
        is_active: users.is_active,
        pin_hash: users.pin_hash,
        password_hash: users.password_hash,
        cancel_password: users.cancel_password,
        meta: users.meta,
        created_at: users.created_at,
        updated_at: users.updated_at,
      })
      .from(users)
      .$dynamic();

    const conditions = [
      eq(users.business_id, requireBusinessId()),
      eq(users.branch_id, requireBranchId()),
    ];
    if (params?.role) {
      // "cafe_waiter" also finds accounts saved with the old name "waiter".
      conditions.push(inArray(users.role, sameRoleNames(params.role)));
    }
    if (params?.is_active !== undefined) {
      conditions.push(eq(users.is_active, params.is_active));
    }

    if (conditions.length > 0) {
      query = query.where(and(...conditions));
    }

    return query.orderBy(users.created_at);
  }


  async createUser(
    name: string,
    password: string,
    role = "waiter",
  ) {
    const passwordHash = await hash(password, 10);
    const [created] = await db
      .insert(users)
      .values({
        name,
        password_hash: passwordHash,
        role,
      })
      .returning();
    return created;
  }

  async verifyPassword(user: any, plain: string) {
    if (!user || !user.password_hash || typeof plain !== "string" || !plain) return false;
    return compare(plain, user.password_hash);
  }

  async findById(id: string) {
    const [user] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, id), eq(users.branch_id, requireBranchId())))
      .limit(1);
    return user || null;
  }

  /**
   * Every account a username could mean at sign-in, most specific first.
   *
   * Staff/branch-admin accounts are unique per branch, so the caller's branch
   * (set by the device token on desktop) comes first. Cross-branch accounts —
   * business owners and platform super admins — have a NULL branch and are only
   * unique within their business, so one username can belong to several of them
   * (e.g. a super admin "superadmin" and an owner also called "superadmin").
   * All of them are returned, in a fixed order, so sign-in never depends on
   * which row Postgres happens to return first.
   *
   * F&B managers are pinned to a branch (branch_id IS NOT NULL) but sign in
   * from the platform portal with no branch context; their username is unique
   * platform-wide (users_fb_manager_username_idx), so they are matched by
   * username alone. (Branch admins are branch-pinned too, but they enroll a
   * device first — the x-device-token sets the branch for the scoped lookup.)
   */
  async findLoginCandidates(username: string) {
    // Branch staff are only looked up on a paired device (its token names the
    // branch). With no device there is no branch, and only cross-branch
    // accounts (owners, platform admins, F&B managers) can sign in.
    const branchId = currentBranchId();
    // Letter case and spaces around the name don't matter, and their own name
    // works as well as their username: phone keyboards type "Abebe" for
    // "abebe". The exact username comes first; the PIN picks between people
    // who share a name.
    const wanted = username.trim().toLowerCase();
    const sameUsername = sql`lower(btrim(${users.username})) = ${wanted}`;
    const scoped = branchId && wanted
      ? await db
          .select()
          .from(users)
          .where(
            and(
              eq(users.branch_id, branchId),
              or(
                sameUsername,
                sql`lower(btrim(${users.name})) = ${wanted}`,
                sql`lower(btrim(coalesce(${users.first_name}, '') || ' ' || coalesce(${users.last_name}, ''))) = ${wanted}`,
              ),
            ),
          )
          .orderBy(
            sql`CASE WHEN ${users.username} = ${username} THEN 0 WHEN ${sameUsername} THEN 1 ELSE 2 END`,
            asc(users.created_at),
            asc(users.id),
          )
          .limit(5)
      : [];

    const crossBranch = await db
      .select()
      .from(users)
      .where(and(eq(users.username, username), isNull(users.branch_id)))
      .orderBy(
        sql`CASE WHEN ${users.role} = 'super_admin' THEN 0 ELSE 1 END`,
        asc(users.created_at),
        asc(users.id),
      );

    const fbManager = await db
      .select()
      .from(users)
      .where(and(eq(users.username, username), eq(users.role, "fb_manager")))
      .limit(1);

    const seen = new Set<string>();
    return [...scoped, ...crossBranch, ...fbManager].filter((u) => {
      if (seen.has(u.id)) return false;
      seen.add(u.id);
      return true;
    });
  }

  /**
   * Resolves a username + password sign-in to the account whose password
   * matches. When several accounts share the username, the password decides
   * which one is meant. An active match wins over a turned-off one; a turned-off
   * match is still returned (is_active = false) so the caller can say the
   * account is turned off instead of "wrong password". null = no match.
   */
  /**
   * The account this username + password opens. With `onlyBusinessId` (a
   * business's own sign-in page) only that business's people can get in.
   */
  async authenticate(
    username: string,
    password: string,
    onlyBusinessId?: string,
    /**
     * Which sign-in this is. Platform admins have a door of their own
     * (/auth/admin/login) and are never let in through the one businesses use,
     * and nobody else is let in through theirs.
     */
    door: "business" | "platform" = "business",
    /**
     * Only accounts for which this says yes may sign in (e.g. the owner page
     * lets owners only). Checked before the password, so a staff account that
     * shares the username can never be picked instead.
     */
    roleAllowed?: (role: string) => boolean,
  ) {
    let inactiveMatch: (typeof users.$inferSelect) | null = null;
    for (const candidate of await this.findLoginCandidates(username)) {
      if ((candidate.role === "super_admin") !== (door === "platform")) continue;
      if (onlyBusinessId && candidate.business_id !== onlyBusinessId) continue;
      if (roleAllowed && !roleAllowed(candidate.role)) continue;
      if (!(await this.verifyPassword(candidate, password))) continue;
      if (candidate.is_active) return candidate;
      inactiveMatch ??= candidate;
    }
    return inactiveMatch;
  }

  /**
   * Branch staff who go by exactly this name (their name, username or
   * "first last"), ignoring letter case. Exact on purpose: a "contains" match
   * let any single letter stand for some staff member. Needs a paired device —
   * without one there is no branch to look in.
   */
  async findStaffByName(name: unknown) {
    const branchId = currentBranchId();
    const wanted = typeof name === "string" ? name.trim().toLowerCase() : "";
    if (!branchId || !wanted || wanted.length > 200) return [];
    return db
      .select({
        id: users.id,
        username: users.username,
        password_hash: users.password_hash,
        pin_hash: users.pin_hash,
        role: users.role,
        role_id: users.role_id,
        business_id: users.business_id,
        branch_id: users.branch_id,
        first_name: users.first_name,
        last_name: users.last_name,
        phone: users.phone,
        is_active: users.is_active,
        meta: users.meta,
      })
      .from(users)
      .where(
        and(
          eq(users.business_id, requireBusinessId()),
          eq(users.branch_id, branchId),
          or(
            sql`lower(btrim(${users.name})) = ${wanted}`,
            sql`lower(btrim(${users.username})) = ${wanted}`,
            sql`lower(btrim(coalesce(${users.first_name}, '') || ' ' || coalesce(${users.last_name}, ''))) = ${wanted}`,
          ),
        ),
      )
      .orderBy(asc(users.created_at), asc(users.id))
      .limit(5);
  }

  /**
   * Set the departments a cashier is attached to. Stored on `meta` so no schema
   * change is needed; merged with any existing meta. The web cashier portal reads
   * this back from pin-login to scope its order queue and split payments.
   */
  async setCashierDepartments(userId: string, departments: string[]) {
    const branchId = requireBranchId();
    const clean = cleanSections(departments);

    const [existing] = await db
      .select({ meta: users.meta })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.branch_id, branchId)))
      .limit(1);
    if (!existing) return null;

    const meta = {
      ...((existing.meta as any) ?? {}),
      cashier_departments: clean,
    };

    const [updated] = await db
      .update(users)
      .set({ meta, updated_at: new Date() })
      .where(and(eq(users.id, userId), eq(users.branch_id, branchId)))
      .returning();

    if (updated) {
      await emitUpdated(db, "user", "USER_UPDATED", updated as any);
    }
    return { id: userId, cashier_departments: clean };
  }

  /**
   * Set the stores a storekeeper works in (Store locations ids). Stored on
   * `meta.store_location_ids`; only stores of this branch are kept.
   */
  async setStoreLocations(userId: string, ids: string[]) {
    const branchId = requireBranchId();
    const wanted = Array.from(
      new Set((Array.isArray(ids) ? ids : []).map((x) => String(x || "").trim()).filter(Boolean)),
    ).filter((x) => /^[0-9a-f-]{36}$/i.test(x));

    const [existing] = await db
      .select({ meta: users.meta })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.branch_id, branchId)))
      .limit(1);
    if (!existing) return null;

    const real = wanted.length
      ? await db
          .select({ id: stockLocations.id })
          .from(stockLocations)
          .where(and(eq(stockLocations.branch_id, branchId), inArray(stockLocations.id, wanted)))
      : [];
    const clean = wanted.filter((id) => real.some((r) => r.id === id));

    const meta = { ...((existing.meta as any) ?? {}), store_location_ids: clean };
    const [updated] = await db
      .update(users)
      .set({ meta, updated_at: new Date() })
      .where(and(eq(users.id, userId), eq(users.branch_id, branchId)))
      .returning();
    if (updated) await emitUpdated(db, "user", "USER_UPDATED", updated as any);
    return { id: userId, store_location_ids: storeIdsFromMeta(meta) };
  }

  /**
   * Set which of the five pages a storekeeper has (My stores, Items sold,
   * Item request, Purchase request, History & report). Saved on
   * `meta.storekeeper_pages`; at least one.
   */
  async setStorekeeperPages(userId: string, pages: unknown) {
    const branchId = requireBranchId();
    const clean = cleanStorekeeperPages(pages);
    if (clean.length === 0) throw new BadRequestException("Pick at least one page.");

    const [existing] = await db
      .select({ meta: users.meta })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.branch_id, branchId)))
      .limit(1);
    if (!existing) return null;

    const meta = { ...((existing.meta as any) ?? {}), storekeeper_pages: clean };
    const [updated] = await db
      .update(users)
      .set({ meta, updated_at: new Date() })
      .where(and(eq(users.id, userId), eq(users.branch_id, branchId)))
      .returning();
    if (updated) await emitUpdated(db, "user", "USER_UPDATED", updated as any);
    return { id: userId, storekeeper_pages: storekeeperPagesFromMeta(meta) };
  }

  async verifyPin(user: any, pin: string) {
    if (!user || typeof pin !== "string" || !pin) return false;
    const pinHash = user.pin_hash || user.password_hash;
    if (!pinHash) return false;
    return compare(pin, pinHash);
  }

  /** The person a sign-in QR code may be made for; says what is missing otherwise. */
  async personForSignInCode(id: string) {
    const user = /^[0-9a-f-]{36}$/i.test(id) ? await this.findById(id) : null;
    if (!user?.business_id || !user.branch_id) {
      throw new NotFoundException("We couldn't find that person.");
    }
    assertCanManageAccount(user);
    const role = normalizeRole(user.role);
    if (CASHIER_ROLES.has(role)) {
      throw new BadRequestException("Cashiers sign in on their own page. They don't need this QR code.");
    }
    if (!user.is_active) throw new BadRequestException("This account is turned off. Turn it on first.");
    if (!user.pin_hash) throw new BadRequestException("Give this person a 4-number PIN first.");
    return {
      id: user.id,
      business_id: user.business_id,
      branch_id: user.branch_id,
      // Which app the QR code opens: the waiter app, or the staff PIN page.
      app: WAITER_ROLES.has(role) ? ("waiter" as const) : ("person" as const),
    };
  }

  async toggleStatus(id: string) {
    const [existing] = await db
      .select({ id: users.id, is_active: users.is_active, role: users.role })
      .from(users)
      .where(and(eq(users.id, id), eq(users.branch_id, requireBranchId())))
      .limit(1);
    if (!existing) throw new Error("We couldn't find that person.");
    assertCanManageAccount(existing);

    const [updated] = await db
      .update(users)
      .set({ is_active: !existing.is_active, updated_at: new Date() })
      .where(eq(users.id, id))
      .returning();

    if (updated) {
      await emitUpdated(db, "user", "USER_UPDATED", updated);
    }
    return updated;
  }

  async deleteUser(id: string) {
    const [existing] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(and(eq(users.id, id), eq(users.branch_id, requireBranchId())))
      .limit(1);
    if (!existing) throw new Error("We couldn't find that person.");
    assertCanManageAccount(existing);

    await emitDeleted(db, "user", "USER_DELETED", id);
    await db.delete(users).where(eq(users.id, id));
  }

  async changePassword(
    id: string,
    currentPassword: string,
    newPassword: string,
  ) {
    // Scope by business, not branch: owners/business admins have branch_id = NULL
    // (cross-branch accounts) so a branch-pinned lookup would never match them and
    // self-service password changes 400 with "User not found". Business scoping
    // still isolates tenants, and the current-password check guards the rest.
    const [user] = await db
      .select({ id: users.id, password_hash: users.password_hash })
      .from(users)
      .where(and(eq(users.id, id), eq(users.business_id, requireBusinessId())))
      .limit(1);

    if (!user) throw new Error("We couldn't find that person.");

    const valid = await compare(currentPassword, user.password_hash!);
    if (!valid) throw new Error("Your current password is wrong.");

    const newHash = await hash(
      newPassword,
      parseInt(process.env.BCRYPT_SALT_ROUNDS || "10", 10),
    );
    await db
      .update(users)
      .set({ password_hash: newHash, updated_at: new Date() })
      .where(eq(users.id, id));
  }

  // Floor staff sign in with a 4-digit PIN stored in `pin_hash` (see verifyPin).
  // Verify the current PIN against the same fallback chain login uses, then
  // rotate `pin_hash` so the new PIN takes effect everywhere it's synced.
  async changePin(id: string, currentPin: string, newPin: string) {
    const [user] = await db
      .select({
        id: users.id,
        pin_hash: users.pin_hash,
        password_hash: users.password_hash,
      })
      .from(users)
      .where(and(eq(users.id, id), eq(users.branch_id, requireBranchId())))
      .limit(1);

    if (!user) throw new Error("We couldn't find that person.");

    const existingHash = user.pin_hash || user.password_hash;
    if (!existingHash) throw new Error("No PIN is set for this account");

    const valid = await compare(currentPin, existingHash);
    if (!valid) throw new Error("Your current PIN is wrong.");

    const newHash = await hash(
      newPin,
      parseInt(process.env.BCRYPT_SALT_ROUNDS || "10", 10),
    );
    const [updated] = await db
      .update(users)
      // The PIN is also the password, so it keeps working on every sign-in screen.
      .set({ pin_hash: newHash, password_hash: newHash, updated_at: new Date() })
      .where(eq(users.id, id))
      .returning();

    if (updated) {
      await emitUpdated(db, "user", "USER_UPDATED", updated as any);
    }
  }

  // Owner/admin credential reset — unlike changePassword/changePin this does NOT
  // require the staff member's current secret. The owner manages staff who may
  // have forgotten their login, so we trust the branch-scoped caller and rotate
  // whichever credential(s) were supplied. Rehashes and re-syncs so the new login
  // works everywhere the account is mirrored.
  async resetCredentials(
    id: string,
    opts: { password?: string; pin?: string },
  ) {
    const branchId = requireBranchId();
    const [user] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(and(eq(users.id, id), eq(users.branch_id, branchId)))
      .limit(1);
    if (!user) throw new Error("We couldn't find that person.");
    assertCanManageAccount(user);

    const saltRounds = parseInt(process.env.BCRYPT_SALT_ROUNDS || "10", 10);
    const updates: Record<string, any> = { updated_at: new Date() };
    if (opts.password) {
      updates.password_hash = await hash(opts.password, saltRounds);
    }
    if (opts.pin) {
      if (!/^\d{4}$/.test(opts.pin)) {
        throw new Error("PIN must be 4 numbers.");
      }
      updates.pin_hash = await hash(opts.pin, saltRounds);
      // A new PIN is also the password, so it works on every sign-in screen.
      if (!updates.password_hash) updates.password_hash = updates.pin_hash;
    }
    if (!updates.password_hash && !updates.pin_hash) {
      throw new Error("Enter a 4-number PIN.");
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, id))
      .returning();

    if (updated) {
      await emitUpdated(db, "user", "USER_UPDATED", updated as any);
    }
  }

  // Owner/admin role change. Branch-scoped; rejects empty roles. F&B managers log
  // in from the platform portal by username alone, so promoting someone to that
  // role requires their username to be unique platform-wide (mirrors register()).
  async changeRole(id: string, role: string) {
    const branchId = requireBranchId();
    if (!String(role || "").trim()) throw new Error("Pick a role.");
    // Never an owner or platform role: those come from the platform admin only.
    const cleanRole = branchStaffRole(role);

    const [existing] = await db
      .select({ id: users.id, username: users.username, role: users.role })
      .from(users)
      .where(and(eq(users.id, id), eq(users.branch_id, branchId)))
      .limit(1);
    if (!existing) throw new Error("We couldn't find that person.");
    assertCanManageAccount(existing);

    if (cleanRole === "fb_manager" && existing.username) {
      const [clash] = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(eq(users.username, existing.username), eq(users.role, "fb_manager")),
        )
        .limit(1);
      if (clash && clash.id !== id) {
        throw new Error(
          "This username is already taken. Pick another one.",
        );
      }
    }

    const [updated] = await db
      .update(users)
      .set({ role: cleanRole, updated_at: new Date() })
      .where(eq(users.id, id))
      .returning();

    if (updated) {
      await emitUpdated(db, "user", "USER_UPDATED", updated as any);
    }
    return updated;
  }

  async register(payload: any) {
    const {
      username,
      password,
      pin,
      cancel_password,
      role_id,
      full_name,
      first_name,
      last_name,
      phone,
    } = payload;
    // Branch staff only. Owner and platform roles are never given out here,
    // whatever the caller sent — those come from the platform admin only.
    const role = branchStaffRole(payload?.role);

    let fname = first_name;
    let lname = last_name;
    if (full_name && !first_name && !last_name) {
      const parts = full_name.split(" ");
      fname = parts[0] || "";
      lname = parts.slice(1).join(" ") || "";
    }

    const existingUser = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.business_id, requireBusinessId()),
          eq(users.username, username),
        ),
      )
      .limit(1);
    if (existingUser.length > 0) {
      throw new Error("This username is already taken in this business.");
    }

    // F&B managers log in from the platform portal with no branch context, so
    // login resolves them by username alone — that requires the username to be
    // unique across the whole platform, not just within the branch.
    if (role === "fb_manager") {
      const [clash] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, username))
        .limit(1);
      if (clash) {
        throw new Error(
          "This username is already taken. Pick another one.",
        );
      }
    }


    if (pin && !/^\d{4}$/.test(String(pin))) {
      throw new Error("PIN must be 4 numbers.");
    }
    const saltRounds = parseInt(process.env.BCRYPT_SALT_ROUNDS || "10", 10);
    const pin_hash = pin ? await hash(String(pin), saltRounds) : null;
    // Staff sign in with a PIN only. A PIN-only account gets its PIN as its
    // password too, so every sign-in screen (till, web cashier, dashboard)
    // takes the same 4 numbers.
    const password_hash = password ? await hash(String(password), saltRounds) : pin_hash;

    if (!password_hash && !pin_hash) {
      throw new Error("Enter a 4-number PIN.");
    }

    const [created] = await db
      .insert(users)
      .values({
        business_id: requireBusinessId(),
        branch_id: requireBranchId(),
        username,
        name: full_name || [fname, lname].filter(Boolean).join(" ") || username,
        password_hash,
        pin_hash,
        ...(payload.id ? { id: payload.id } : {}),
        cancel_password: cancel_password || null,
        role,
        role_id: role_id || null,
        first_name: fname,
        last_name: lname,
        phone,
        // A cashier's sections are saved together with the account, so a new
        // cashier can never be left with more than they were given.
        ...(isCashier(role) && cleanSections(payload.cashier_departments).length > 0
          ? { meta: { cashier_departments: cleanSections(payload.cashier_departments) } }
          : {}),
        // A storekeeper's pages, picked when adding them (all five when none sent).
        ...(role === "storekeeper" && cleanStorekeeperPages(payload.storekeeper_pages).length > 0
          ? { meta: { storekeeper_pages: cleanStorekeeperPages(payload.storekeeper_pages) } }
          : {}),
      })
      .returning({
        id: users.id,
        username: users.username,
        role: users.role,
        role_id: users.role_id,
        first_name: users.first_name,
        last_name: users.last_name,
        phone: users.phone,
        created_at: users.created_at,
        is_active: users.is_active,
        password_hash: users.password_hash,
        pin_hash: users.pin_hash,
        meta: users.meta,
      });

    if (created) {
      await emitCreated(db, "user", "USER_CREATED", created as any);
    }
    return created;
  }

  async updateProfile(userId: string, payload: any) {
    const {
      full_name,
      username,
      first_name,
      last_name,
      phone,
      role_id,
    } = payload;

    let fname = first_name;
    let lname = last_name;
    if (full_name && !first_name && !last_name) {
      const parts = full_name.split(" ");
      fname = parts[0] || "";
      lname = parts.slice(1).join(" ") || "";
    }

    const [existing] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.branch_id, requireBranchId())))
      .limit(1);
    if (!existing) {
      throw new Error("We couldn't find that person.");
    }
    assertCanManageAccount(existing);

    const updates: Record<string, any> = {};
    if (username !== undefined) updates.username = username;
    if (fname !== undefined) updates.first_name = fname;
    if (lname !== undefined) updates.last_name = lname;
    if (phone !== undefined) updates.phone = phone;
    if (role_id !== undefined) updates.role_id = role_id;

    if (Object.keys(updates).length === 0) {
      throw new Error("Nothing to change.");
    }

    const [updated] = await db
      .update(users)
      .set({ ...updates, updated_at: new Date() })
      .where(eq(users.id, userId))
      .returning({
        id: users.id,
        username: users.username,
        role: users.role,
        role_id: users.role_id,
        first_name: users.first_name,
        last_name: users.last_name,
        phone: users.phone,
        updated_at: users.updated_at,
        is_active: users.is_active,
        meta: users.meta,
      });

    if (updated) {
      await emitUpdated(db, "user", "USER_UPDATED", updated as any);
    }
    return updated;
  }
}
