import { apiFetch, getAdminToken, getToken } from "./api";
import {
  CONFIGURABLE_ROLES,
  clearPermissions,
  fetchMyPermissions,
} from "./permissions";
import { announceBrandChange, clearCachedBrand } from "./tenant-brand";
import { rememberSignInPage } from "./business-link";

export type SessionUser = {
  id: string;
  username: string;
  role: string;
  full_name?: string;
};

// Writes a persistent, cross-tab cookie. Mobile Safari/Chrome are strict about
// SameSite=Lax cookies set from JS over HTTPS: without `Secure` they may be
// dropped, which is why a fresh tab on a phone looked "logged out".
function setCookie(name: string, value: string, maxAgeSeconds: number) {
  const secure =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? " Secure;"
      : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax;${secure}`;
}

// Keep the back-office session around for a week so reopening the app / new tabs
// on mobile doesn't force a re-login mid-day.
const SESSION_MAX_AGE = 7 * 24 * 3600;
// Platform admins can enter every business, so their session is short. Matches
// the 2-hour sign-in the backend gives them at /auth/admin/login.
const ADMIN_SESSION_MAX_AGE = 2 * 3600;

// Owners and branch staff share the /auth/login endpoint and the pa_token
// session, but live behind separate login pages so each stays focused: owners
// on /login, branch operators (who must enroll a device first) on /branch.
// Platform admins have their own door, /admin (adminLogin below); the backend
// refuses them everywhere else.
const OWNER_PORTAL_ROLES = ["owner", "business_admin"];
// A business's own sign-in page (/<slug>) is for its owners only.
const BUSINESS_PAGE_ROLES = ["owner", "business_admin"];
// Every configurable (operation-level) role signs in through the branch portal;
// what they can then see is governed by their role's permissions. Resolved
// lazily because permissions.ts imports roleLabel from here (circular import).
const operatorPortalRoles = () => CONFIGURABLE_ROLES.map((r) => r.value);

// Token lives in a JS-readable cookie so middleware can guard routes and the API
// client can attach it. This is a back-office tool; if you later need stronger
// protection, move to an httpOnly cookie set by a Next route handler.
async function authenticate(
  username: string,
  password: string,
  allowedRoles: string[],
  rejectionMessage: string,
  extra: { business_slug?: string } = {},
): Promise<SessionUser> {
  const data = await apiFetch<any>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password, ...extra }),
  });
  const token = data?.token?.access_token;
  if (!token) throw new Error("We couldn't sign you in. Please try again.");

  if (!allowedRoles.includes(data.user?.role)) {
    throw new Error(rejectionMessage);
  }

  await startSession(token, data.user, SESSION_MAX_AGE);
  return data.user;
}

async function startSession(token: string, user: SessionUser, maxAge: number) {
  setCookie("pa_token", token, maxAge);
  localStorage.setItem("pa_user", JSON.stringify(user));
  // Load this user's effective permissions so the nav and route guard are ready
  // before the dashboard renders. Best-effort: failures fall back to all-allowed.
  await fetchMyPermissions();
  // The business's logo and colour (or the platform look) for what comes next.
  announceBrandChange();
}

/** What the platform admin sign-in asks for next. */
export type AdminSignInStep =
  | { kind: "code" }
  | { kind: "setup"; secret: string; otpauthUrl: string }
  | { kind: "done"; user: SessionUser };

/**
 * Platform admin sign-in (/admin). Call first without a code: a right password
 * comes back asking for the 6-digit code (or, the first time, for the app to be
 * set up). Call again with the code to sign in.
 */
export async function adminLogin(username: string, password: string, code?: string): Promise<AdminSignInStep> {
  const data = await apiFetch<{
    status?: string;
    secret?: string;
    otpauth_url?: string;
    token?: { access_token?: string };
    user?: SessionUser;
  }>("/auth/admin/login", {
    method: "POST",
    body: JSON.stringify({ username, password, ...(code ? { code } : {}) }),
  });
  if (data?.status === "code_required") return { kind: "code" };
  if (data?.status === "setup_required") {
    return { kind: "setup", secret: data.secret ?? "", otpauthUrl: data.otpauth_url ?? "" };
  }
  const token = data?.token?.access_token;
  if (!token || data.user?.role !== "super_admin") throw new Error("We couldn't sign you in. Please try again.");
  await startSession(token, data.user, ADMIN_SESSION_MAX_AGE);
  // Signing out, or the 2 hours running out, comes back to /admin.
  rememberSignInPage("admin");
  return { kind: "done", user: data.user };
}

// Owner / platform sign-in (/login), or a business's own page (/<slug>), where
// only that business's owners get in.
export async function login(username: string, password: string, businessSlug?: string): Promise<SessionUser> {
  const user = await authenticate(
    username,
    password,
    businessSlug ? BUSINESS_PAGE_ROLES : OWNER_PORTAL_ROLES,
    "This sign-in is for owners. Staff, please use the branch sign-in.",
    businessSlug ? { business_slug: businessSlug } : {},
  );
  // Signing out later comes back to this same page.
  rememberSignInPage(businessSlug ?? null);
  return user;
}

// Branch-operator sign-in (/branch) for branch admins, F&B managers and finance
// staff, used after the device has been enrolled to a branch.
// On a business's own staff page (/<slug>/branch) only that business's staff get in.
export async function operatorLogin(
  username: string,
  password: string,
  businessSlug?: string,
): Promise<SessionUser> {
  const user = await authenticate(
    username,
    password,
    operatorPortalRoles(),
    "This sign-in is for branch staff. Owners, please use the main sign-in.",
    businessSlug ? { business_slug: businessSlug } : {},
  );
  // Signing out later comes back to this same page.
  rememberSignInPage(businessSlug ? `${businessSlug}/branch` : "branch");
  return user;
}

export function logout() {
  document.cookie = "pa_token=; path=/; max-age=0";
  localStorage.removeItem("pa_user");
  clearPermissions();
  clearCachedBrand("dashboard");
}

// Super-admin only: sign in as the given business's owner without their
// password. Stashes the admin's own session (token + user) so returnToAdmin()
// can restore it instantly, then swaps pa_token/pa_user to the owner session
// exactly like a normal login.
export async function impersonateOwner(businessId: string): Promise<SessionUser> {
  const adminToken = getToken();
  const adminUser = getUser();
  if (!adminToken || !adminUser) throw new Error("Please sign in again.");

  const data = await apiFetch<any>(`/platform/businesses/${businessId}/impersonate`, {
    method: "POST",
  });
  const token = data?.token?.access_token;
  if (!token) throw new Error("We couldn't open this business. Please try again.");

  setCookie("pa_admin_token", adminToken, ADMIN_SESSION_MAX_AGE);
  localStorage.setItem("pa_admin_user", JSON.stringify(adminUser));

  setCookie("pa_token", token, SESSION_MAX_AGE);
  localStorage.setItem("pa_user", JSON.stringify(data.user));
  document.cookie = "pa_branch=; path=/; max-age=0";
  await fetchMyPermissions();
  announceBrandChange();
  return data.user;
}

// True while a super admin is impersonating a business owner.
export function isImpersonating(): boolean {
  return !!getAdminToken();
}

// Restore the stashed super-admin session, discarding the impersonated one.
// Client-side only — there's no session/token revocation in this app, so the
// stashed admin token is still valid and simply swapping back is sufficient.
export async function returnToAdmin(): Promise<void> {
  const adminToken = getAdminToken();
  const adminUserRaw = localStorage.getItem("pa_admin_user");
  if (!adminToken || !adminUserRaw) return;

  setCookie("pa_token", adminToken, ADMIN_SESSION_MAX_AGE);
  localStorage.setItem("pa_user", adminUserRaw);
  document.cookie = "pa_admin_token=; path=/; max-age=0";
  localStorage.removeItem("pa_admin_user");
  document.cookie = "pa_branch=; path=/; max-age=0";
  await fetchMyPermissions();
  announceBrandChange();
}

export function getUser(): SessionUser | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem("pa_user") || "null");
  } catch {
    return null;
  }
}

// Persist edits to the signed-in user (e.g. after a profile update) so the
// sidebar and other reads reflect the change without a re-login.
export function setUser(user: SessionUser) {
  localStorage.setItem("pa_user", JSON.stringify(user));
}

// The one place role keys become words people see. Every badge, role picker
// and profile goes through roleLabel().
const ROLE_LABELS: Record<string, string> = {
  super_admin: "Platform admin",
  owner: "Owner",
  business_admin: "Owner",
  admin: "Manager",
  fb_manager: "Food & drinks manager",
  finance: "Finance",
  cashier: "Cashier",
  cafe_cashier: "Cashier",
  cafe_waiter: "Waiter",
  waiter: "Waiter",
  kitchen_staff: "Kitchen",
  kitchen: "Kitchen",
  barista: "Barista",
  host: "Host",
  storekeeper: "Storekeeper",
  accountant: "Accountant",
  housekeeping: "Housekeeping",
};

export function roleLabel(role?: string | null): string {
  if (!role) return "—";
  const label = ROLE_LABELS[role] ?? role.replace(/_/g, " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}
