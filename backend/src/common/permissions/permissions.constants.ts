// Shared RBAC vocabulary for the web back office. The real lists live in
// role-rules.ts (copied from shared/permissions/role-rules.ts, the same file
// the web app uses); this file keeps the old names the server imports.

import {
  ACTIONS,
  CONFIGURABLE_ROLES,
  RESOURCES,
  STORE_RESOURCES,
  allAllowedMatrix,
  effectiveMatrix,
  isAllAccessRole,
  ALL_ACCESS_ROLES,
  type Action,
  type PermissionMatrix,
  type Resource,
  type ResourcePermissions,
} from "./role-rules";

export {
  ACTIONS,
  CONFIGURABLE_ROLES,
  RESOURCES,
  allAllowedMatrix,
  isAllAccessRole,
  ALL_ACCESS_ROLES,
  type Action,
  type PermissionMatrix,
  type Resource,
  type ResourcePermissions,
};

// Resources whose permission also carries a store list.
export const LOCATION_SCOPED_RESOURCES = new Set<string>(STORE_RESOURCES);

/**
 * A role's saved matrix with its own starting values for anything not saved,
 * and the role's locks on top (see role-rules.ts).
 */
export function withDefaults(role: string | null | undefined, stored?: PermissionMatrix | null): PermissionMatrix {
  return effectiveMatrix(role, stored ?? null);
}
