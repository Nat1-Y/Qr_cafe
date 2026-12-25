import { stopPhoneAlerts } from "@/lib/notify/phone-alerts";
import { apiFetch, getAdminToken, getToken, tokenRole } from "./api";
import {
  CONFIGURABLE_ROLES,
  clearPermissions,
  fetchMyPermissions,
} from "./permissions";
import { announceBrandChange, clearCachedBrand } from "./tenant-brand";
import { rememberSignInPage } from "./business-link";
import { setWindowPerson } from "./person";
import { dropSession, keepSession, othersSignedIn, windowPersonId, windowSession } from "./window-session";
import { isTabletRole } from "./role-pages";

export type SessionUser = {
  id: string;
  username: string;
  role: string;
  full_name?: string;
  /** Kitchen/bar staff on an order tablet: their home is /kitchen. */
  screen?: boolean;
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
// An order tablet stays signed in, like a waiter phone (the server ties that
// sign-in to the tablet).
const TABLET_SESSION_MAX_AGE = 365 * 24 * 3600;
const sessionAge = (user?: SessionUser) => (user?.screen ? TABLET_SESSION_MAX_AGE : SESSION_MAX_AGE);

/** Where a person starts after signing in. */
export const homeOf = (user: SessionUser, fallback: (role: string) => string) =>
  user.screen || isTabletRole(user.role) ? "/kitchen" : fallback(user.role);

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
  extra: { business_slug?: string; portal: "owner" | "staff" },
): Promise<SessionUser> {
  // A sign-in that fails here must never leave an older one behind.
  logout();
  // The server also checks the page (portal): staff get no sign-in at all
  // from the owner page, and owners none from the staff page.
  const data = await apiFetch<any>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password, ...extra }),
  });
  const token = data?.token?.access_token;
  if (!token) throw new Error("We couldn't sign you in. Please try again.");

  if (!allowedRoles.includes(data.user?.role)) {
    throw new Error(rejectionMessage);
  }

  await startSession(token, data.user, sessionAge(data.user));
  return data.user;
}

async function startSession(token: string, user: SessionUser, maxAge: number, ownApp = false) {
  // A sign-in in a person's own app (shared tablet) is kept for that app
  // only; any other sign-in in this window is no longer tied to one.
  if (ownApp) {
    setWindowPerson(user.id);
    keepSession(user.id, token, user);
  } else setWindowPerson(null);
  setCookie("pa_token", token, maxAge);
  localStorage.setItem("pa_user", JSON.stringify(user));
  // Load this user's effective permissions so the nav and route guard are ready
  // before the dashboard renders. Best-effort: failures fall back to all-allowed.
  await fetchMyPermissions();
  // The business's logo and colour (or the platform look) for what comes next.
  announceBrandChange();
}

/** Platform admin sign-in (/admin), with username and password. */
export async function adminLogin(username: string, password: string): Promise<SessionUser> {
  const data = await apiFetch<{
    token?: { access_token?: string };
    user?: SessionUser;
  }>("/auth/admin/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
  const token = data?.token?.access_token;
  if (!token || !data.user || data.user.role !== "super_admin") {
    throw new Error("We couldn't sign you in. Please try again.");
  }
  await startSession(token, data.user, ADMIN_SESSION_MAX_AGE);
  // Signing out, or the 2 hours running out, comes back to /admin.
  rememberSignInPage("admin");
  return data.user;
}

// Owner / platform sign-in (/login), or a business's own page (/<slug>), where
// only that business's owners get in.
export async function login(username: string, password: string, businessSlug?: string): Promise<SessionUser> {
  const user = await authenticate(
    username,
    password,
    businessSlug ? BUSINESS_PAGE_ROLES : OWNER_PORTAL_ROLES,
    "This sign-in is for owners. Staff, please use the staff sign-in.",
    businessSlug ? { business_slug: businessSlug, portal: "owner" } : { portal: "owner" },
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
    "This sign-in is for staff. Owners, please use the owner sign-in.",
    businessSlug ? { business_slug: businessSlug, portal: "staff" } : { portal: "staff" },
  );
  // Signing out later comes back to this same page.
  rememberSignInPage(businessSlug ? `${businessSlug}/branch` : "branch");
  return user;
}

// PIN sign-in on a person's own phone (/branch/pin), set up with their QR code.
export async function personLogin(userId: string, pin: string): Promise<SessionUser> {
  logout();
  const data = await apiFetch<{ token?: { access_token?: string }; user?: SessionUser }>(
    "/auth/person-login",
    { method: "POST", body: JSON.stringify({ user_id: userId, pin }) },
  );
  const token = data?.token?.access_token;
  if (!token || !data.user) throw new Error("We couldn't sign you in. Please try again.");
  // This window is this person's own app (several people can share a tablet,
  // each signed in in their own app icon at the same time).
  await startSession(token, data.user, sessionAge(data.user), true);
  // Signing out, or the sign-in running out, comes back to the PIN page.
  rememberSignInPage("branch/pin");
  return data.user;
}

export function logout() {
  const mine = windowPersonId();
  if (mine) {
    // A person's own app on a shared tablet: only this person signs out.
    // Others signed in in their own app icons stay signed in.
    const own = windowSession();
    if (own) stopPhoneAlerts(own.token, othersSignedIn(mine));
    dropSession(mine);
    clearPermissions();
    const cookieUser = (() => {
      try {
        return JSON.parse(localStorage.getItem("pa_user") || "null")?.id;
      } catch {
        return null;
      }
    })();
    if (cookieUser === mine) {
      document.cookie = "pa_token=; path=/; max-age=0";
      localStorage.removeItem("pa_user");
    }
    return;
  }
  stopPhoneAlerts(getToken());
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
  // A person's own app window: that person, whoever else signed in since.
  if (windowPersonId()) {
    const own = windowSession();
    if (!own) return null;
    const role = tokenRole();
    const user = own.user as unknown as SessionUser;
    return role && user.role !== role ? { ...user, role } : user;
  }
  try {
    const user: SessionUser | null = JSON.parse(localStorage.getItem("pa_user") || "null");
    // The token's role wins: a staff sign-in never shows the owner's pages,
    // whatever the saved copy says.
    const role = tokenRole();
    return user && role && user.role !== role ? { ...user, role } : user;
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
  tablet: "Tablet",
  // Old roles, now Tablet.
  kitchen_staff: "Tablet",
  kitchen: "Tablet",
  barista: "Tablet",
  host: "Host",
  storekeeper: "Storekeeper",
  accountant: "Accountant",
  supervisor: "Supervisor",
  housekeeping: "Housekeeper",
  buyer: "Buyer",
  purchaser: "Purchaser",
  control_person: "Control person",
};

export function roleLabel(role?: string | null): string {
  if (!role) return "—";
  const label = ROLE_LABELS[role] ?? role.replace(/_/g, " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}
