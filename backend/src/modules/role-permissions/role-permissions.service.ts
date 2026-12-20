import { ForbiddenException, Injectable } from "@nestjs/common";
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
  MANAGER_ONLY_RESOURCES,
  MONEY_RESOURCES,
  isFloorRole,
  isNoMoneyRole,
} from "../../common/permissions/roles";
import { myStoreIds } from "../../common/permissions/storekeeper";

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

  /** Effective matrix for an explicit role (all-access roles → everything). */
  async getEffective(role?: string | null): Promise<PermissionMatrix> {
    if (isAllAccessRole(role)) return allAllowedMatrix();
    if (!role) return allAllowedMatrix();
    const matrix = withDefaults(await this.storedFor(role));
    // Floor staff never manage accounts, roles or devices (PermissionsGuard
    // refuses it whatever is stored); say so here too, so the app hides it.
    if (isFloorRole(role)) {
      for (const resource of MANAGER_ONLY_RESOURCES) {
        if (matrix[resource]) {
          matrix[resource] = { ...matrix[resource], write: false, update: false, delete: false };
        }
      }
    }
    // Storekeepers and purchasers never get orders or money.
    if (isNoMoneyRole(role)) {
      for (const resource of MONEY_RESOURCES) {
        matrix[resource] = { read: false, write: false, update: false, delete: false };
      }
    }
    return matrix;
  }

  /** Effective matrix for the signed-in user (drives the web nav/guard). */
  async getMine(): Promise<{ role: string | null; permissions: PermissionMatrix }> {
    const t = getTenant();
    const role = t?.role ?? null;
    // Platform/owner scopes are always full-access regardless of role string.
    if (t?.scope === "platform" || t?.scope === "owner" || isAllAccessRole(role)) {
      return { role, permissions: allAllowedMatrix() };
    }
    return { role, permissions: await this.getEffective(role) };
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
    return matrix[resource]?.locations ?? [];
  }

  /** Every configurable role's matrix for the business — for the editor. */
  async list(): Promise<{ role: string; permissions: PermissionMatrix }[]> {
    const rows = await db
      .select()
      .from(role_permissions)
      .where(eq(role_permissions.business_id, requireBusinessId()));
    const byRole = new Map(
      rows.map((r) => [r.role, r.permissions as PermissionMatrix]),
    );
    return CONFIGURABLE_ROLES.map((role) => ({
      role,
      permissions: withDefaults(byRole.get(role) ?? null),
    }));
  }

  /** Upsert a role's matrix. Owner / business_admin / super_admin only. */
  async upsert(role: string, permissions: PermissionMatrix): Promise<PermissionMatrix> {
    const t = getTenant();
    const canEdit =
      t?.scope === "platform" || t?.scope === "owner" || isAllAccessRole(t?.role);
    if (!canEdit) {
      throw new ForbiddenException("Only the owner can change what roles can do.");
    }
    if (!CONFIGURABLE_ROLES.includes(role as (typeof CONFIGURABLE_ROLES)[number])) {
      throw new ForbiddenException("This role can't be changed.");
    }
    const clean = withDefaults(permissions);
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
