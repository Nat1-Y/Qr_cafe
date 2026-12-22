import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { role_permissions } from "../../db/schema";
import { getTenant, requireBusinessId } from "../../common/tenant/tenant-context";
import {
  CONFIGURABLE_ROLES,
  PermissionMatrix,
  allAllowedMatrix,
  isAllAccessRole,
  withDefaults,
} from "../../common/permissions/permissions.constants";
import {
  ALL_STORES,
  applyLocks,
  isConfigurableRole,
  isFixedRole,
  startingMatrix,
} from "../../common/permissions/role-rules";
import { myStoreIds, myStorekeeperPages } from "../../common/permissions/storekeeper";

@Injectable()
export class RolePermissionsService {
  /** Raw stored matrix for a role in the current business, or null if unset. */
  private async storedFor(role: string): Promise<PermissionMatrix | null> {
    const [row] = await db
      .select()
      .from(role_permissions)
      .where(
        and(
          eq(role_permissions.business_id, requireBusinessId()),
          eq(role_permissions.role, role),
        ),
      )
      .limit(1);
    return (row?.permissions as PermissionMatrix) ?? null;
  }

  /**
   * What a role really has in this business: the owner's saved choices (or
   * the role's starting set), with the role's locks on top. See role-rules.ts.
   */
  async getEffective(role?: string | null): Promise<PermissionMatrix> {
    if (isAllAccessRole(role)) return allAllowedMatrix();
    if (!role) return allAllowedMatrix(); // the till app (no person signed in)
    const stored = isConfigurableRole(role) && !isFixedRole(role) ? await this.storedFor(role) : null;
    return withDefaults(role, stored);
  }

  /** Effective matrix for the signed-in user (drives the web nav/guard). */
  async getMine(): Promise<{ role: string | null; permissions: PermissionMatrix; storekeeper_pages?: string[] }> {
    const t = getTenant();
    const role = t?.role ?? null;
    // Platform/owner scopes are always full-access regardless of role string.
    if (t?.scope === "platform" || t?.scope === "owner" || isAllAccessRole(role)) {
      return { role, permissions: allAllowedMatrix() };
    }
    // A storekeeper's own pages (the owner picks them per person).
    const pages = await myStorekeeperPages();
    return { role, permissions: await this.getEffective(role), ...(pages ? { storekeeper_pages: pages } : {}) };
  }

  /**
   * Allowed stock-location ids for the signed-in user's role, for a
   * location-scoped resource ("inventory" | "transfers"). `null` means
   * unrestricted (platform/owner scope or an all-access role) — callers
   * should skip location filtering entirely. An array (possibly empty) means
   * the caller must restrict to exactly those location ids.
   */
  async getAllowedLocations(resource: "inventory" | "transfers"): Promise<string[] | null> {
    const t = getTenant();
    if (!t?.role || t.scope === "platform" || t.scope === "owner" || isAllAccessRole(t.role)) {
      return null;
    }
    // A storekeeper works only in the stores given to them (not per role).
    const mine = await myStoreIds();
    if (mine !== null) return mine;
    const matrix = await this.getEffective(t.role);
    const stores = matrix[resource]?.locations ?? [];
    // "*" = every store, also ones added later.
    return stores.includes(ALL_STORES) ? null : stores;
  }

  /**
   * Every configurable role for the editor: what it has now, its starting
   * set (for "Back to the start"), and whether the owner saved choices.
   */
  async list(): Promise<
    { role: string; permissions: PermissionMatrix; starting: PermissionMatrix; saved: boolean }[]
  > {
    const rows = await db
      .select()
      .from(role_permissions)
      .where(eq(role_permissions.business_id, requireBusinessId()));
    const byRole = new Map(
      rows.map((r) => [r.role, r.permissions as PermissionMatrix]),
    );
    return CONFIGURABLE_ROLES.map((role) => {
      const stored = isFixedRole(role) ? null : (byRole.get(role) ?? null);
      return {
        role,
        permissions: withDefaults(role, stored),
        starting: startingMatrix(role),
        saved: !!stored,
      };
    });
  }

  /** Forget the owner's choices for a role: it goes back to its starting set. */
  async reset(role: string): Promise<PermissionMatrix> {
    const t = getTenant();
    const canEdit =
      t?.scope === "platform" || t?.scope === "owner" || isAllAccessRole(t?.role);
    if (!canEdit) {
      throw new ForbiddenException("Only the owner can change what roles can do.");
    }
    if (!isConfigurableRole(role)) {
      throw new ForbiddenException("This role can't be changed.");
    }
    await db
      .delete(role_permissions)
      .where(
        and(eq(role_permissions.business_id, requireBusinessId()), eq(role_permissions.role, role)),
      );
    return startingMatrix(role);
  }

  /** Upsert a role's matrix. Owner / business_admin / super_admin only. */
  async upsert(role: string, permissions: PermissionMatrix): Promise<PermissionMatrix> {
    const t = getTenant();
    const canEdit =
      t?.scope === "platform" || t?.scope === "owner" || isAllAccessRole(t?.role);
    if (!canEdit) {
      throw new ForbiddenException("Only the owner can change what roles can do.");
    }
    if (!isConfigurableRole(role)) {
      throw new ForbiddenException("This role can't be changed.");
    }
    if (isFixedRole(role)) {
      throw new BadRequestException("This role has its own pages. There is nothing to change here.");
    }
    if (!permissions || typeof permissions !== "object" || Array.isArray(permissions)) {
      throw new BadRequestException("Choose what this role can do.");
    }
    // Only real switches are kept; the role's locks always win.
    const clean = applyLocks(role, withDefaults(role, permissions));
    const business_id = requireBusinessId();
    await db
      .insert(role_permissions)
      .values({ business_id, role, permissions: clean })
      .onConflictDoUpdate({
        target: [role_permissions.business_id, role_permissions.role],
        set: { permissions: clean, updated_at: new Date() },
      });
    return clean;
  }
}

