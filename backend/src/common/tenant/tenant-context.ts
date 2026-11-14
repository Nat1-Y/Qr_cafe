import { AsyncLocalStorage } from "node:async_hooks";
import { ConflictException } from "@nestjs/common";

/**
 * Shown when an owner's business has no branch yet. Branches are created by
 * hand (platform → business → Add branch), never automatically, so until then
 * every branch-scoped page answers with this instead of a 500. Keep it a plain
 * sentence: the web's friendlyError() shows plain 4xx messages as-is.
 */
export const NO_BRANCH_MESSAGE =
  "This business has no branch yet. Add a branch first, then try again.";

// Sentinel IDs of the default business/branch seeded by the multi-tenant migration.
// Used as the fallback tenant for requests that don't yet carry tenant info (the
// offline desktop app until phase 3 device tokens land).
export const DEFAULT_BUSINESS_ID = "00000000-0000-0000-0000-000000000001";
export const DEFAULT_BRANCH_ID = "00000000-0000-0000-0000-000000000002";

// "public" = an unauthenticated guest request (QR self-ordering, /api/public/*)
// before its table token has been resolved. It is never pinned to a branch, so
// requireBranchId()/requireBusinessId() throw instead of falling back to the
// default tenant — a public handler that forgets to resolve its token fails
// loudly rather than reading the default branch's data.
export type TenantScope = "platform" | "owner" | "branch" | "public";

export interface TenantContext {
  /** null only for platform super admins (no owning business). */
  businessId: string | null;
  /** null for platform/owner scopes not pinned to a single branch. */
  branchId: string | null;
  scope: TenantScope;
  userId?: string | null;
  username?: string | null;
  /** Role string from the JWT (web back office). Null for device-token (POS). */
  role?: string | null;
  /** Set when the request came from a paired device (x-device-token). */
  deviceId?: string | null;
  /** True when a signed-in person (a valid sign-in token) made the request. */
  signedIn?: boolean;
}

const storage = new AsyncLocalStorage<TenantContext>();

export function runWithTenant<T>(ctx: TenantContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

export function getTenant(): TenantContext | undefined {
  return storage.getStore();
}

/**
 * Active branch id for branch-scoped reads/writes. Falls back to the default
 * branch so the offline desktop app keeps working before phase 3. Throws for
 * platform/owner scopes that aren't pinned to a branch — those code paths must
 * pass an explicit branch instead of relying on the ambient one.
 */
export function requireBranchId(): string {
  const t = getTenant();
  if (t?.branchId) return t.branchId;
  // The tenant middleware already fell back to the owner's first branch, so a
  // null here means the business has none. That's an expected state (branches
  // are added manually), not a server bug — answer 409 with a clear message.
  if (t?.scope === "owner") {
    throw new ConflictException({ message: NO_BRANCH_MESSAGE, code: "NO_BRANCH" });
  }
  if (t && t.scope !== "branch") {
    throw new Error(
      `No branch in context for scope "${t.scope}". Pass an explicit branch id.`,
    );
  }
  return DEFAULT_BRANCH_ID;
}

export function requireBusinessId(): string {
  const t = getTenant();
  if (t?.scope === "public" && !t.businessId) {
    throw new Error("No business in context for a public request.");
  }
  return t?.businessId ?? DEFAULT_BUSINESS_ID;
}

/** Context for a public (guest) request before its QR token is resolved. */
export const PUBLIC_TENANT: TenantContext = {
  businessId: null,
  branchId: null,
  scope: "public",
  userId: null,
  username: null,
  role: null,
};

/**
 * Sign-in, pairing and health requests that carry no device token and no
 * sign-in token. They belong to no business and no branch: a branch is only
 * ever taken from a device token or a signed token, never from a header the
 * caller typed. Branch lookups throw instead of reading the default branch.
 */
export const ANONYMOUS_TENANT: TenantContext = {
  businessId: null,
  branchId: null,
  scope: "public",
  userId: null,
  username: null,
  role: null,
};

/** The branch this request is pinned to, or null (never the default branch). */
export function currentBranchId(): string | null {
  return getTenant()?.branchId ?? null;
}

/** Spread into insert values for the 22 fully branch-scoped tables. */
export function tenantInsert(): { business_id: string; branch_id: string } {
  return { business_id: requireBusinessId(), branch_id: requireBranchId() };
}
