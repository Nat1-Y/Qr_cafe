// Thin client for the NestJS backend. The super-admin app is online-only and
// talks to the same API the desktop app syncs against.
import { ERROR_TEXT, messageForStatus } from "./errors";
import { signInPath } from "./business-link";
import { dropSession, installWindowSessionSync, windowEnrollment, windowPersonId, windowSession } from "./window-session";

// A tablet shared by several people: each app icon keeps its own sign-in.
installWindowSessionSync();

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export function getToken(): string | null {
  // A person's own app window (shared tablet) uses only that person's sign-in,
  // never whoever signed in last in another app icon.
  if (typeof window !== "undefined" && windowPersonId()) return windowSession()?.token ?? null;
  return readCookie("pa_token");
}

/**
 * The role inside the sign-in token itself. The saved user in localStorage is
 * only a copy that can go stale (or be changed by hand); the token is what the
 * server checks, so the app trusts this one when they differ.
 */
export function tokenRole(): string | null {
  const token = getToken();
  if (!token) return null;
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), "=");
    const role = JSON.parse(atob(padded))?.role;
    return typeof role === "string" ? role : null;
  } catch {
    return null;
  }
}

// Set only while a super admin is impersonating a business owner — holds their
// own token so "Return to admin" can restore it without a fresh login.
export function getAdminToken(): string | null {
  return readCookie("pa_admin_token");
}

// The branch the owner has selected via the branch switcher. Sent as x-branch-id
// so the backend scopes every request to that branch.
export function getBranchId(): string | null {
  return readCookie("pa_branch");
}

export function setBranchId(id: string) {
  document.cookie = `pa_branch=${encodeURIComponent(id)}; path=/; max-age=${30 * 24 * 3600}; samesite=lax`;
}

// The enrolled device token, read straight from localStorage to avoid a circular
// import with lib/device.ts (which owns enrollment and imports API_BASE here).
// Keep the storage key in sync with lib/device.ts.
function getDeviceToken(): string | null {
  if (typeof window === "undefined") return null;
  const own = windowEnrollment();
  if (own) return own.token;
  try {
    return JSON.parse(localStorage.getItem("pa_device") || "null")?.token ?? null;
  } catch {
    return null;
  }
}

/** A picture that needs the sign-in to open (an <img> can't send it). */
export async function apiPicture(path: string): Promise<Blob> {
  return apiFetch<Blob>(path, { picture: true });
}

export async function apiFetch<T = any>(
  path: string,
  { anonymous, picture, ...opts }: RequestInit & { anonymous?: boolean; picture?: boolean } = {},
): Promise<T> {
  // anonymous: no sign-in, branch or device key at all (for example a sign-in
  // QR code, where the code itself is the key).
  const token = anonymous ? null : getToken();
  const branchId = anonymous ? null : getBranchId();
  // Branch admins enroll this device (see lib/device.ts); the device token pins
  // every request — including the unauthenticated /auth/login — to the enrolled
  // branch, so login can resolve a branch-scoped admin by username. Owners /
  // platform admins never enroll, so this header is simply absent for them.
  const deviceToken = anonymous ? null : getDeviceToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      // The backend gates several routes on this client marker.
      "X-App-Client": "tauri-pos-app",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(branchId ? { "X-Branch-Id": branchId } : {}),
      ...(deviceToken ? { "x-device-token": deviceToken } : {}),
      ...(opts.headers || {}),
    },
  });

  // An expired/invalid session comes back as 401. The pa_token cookie can outlive
  // the 8h JWT, so the app may look "signed in" while every call is rejected.
  // Only act when we actually sent a token (so a wrong-password 401 on a login
  // page, which carries no token, still surfaces its error normally). Clear the
  // stale cookie and bounce to login instead of leaking a raw error to the UI.
  if (res.status === 401 && token && typeof window !== "undefined") {
    const mine = windowPersonId();
    if (mine) {
      // This person's own app: only their sign-in ends, then their PIN again.
      dropSession(mine);
      if (readCookie("pa_token") === token) document.cookie = "pa_token=; path=/; max-age=0";
      if (window.location.pathname !== "/branch/pin") window.location.href = `/branch/pin?p=${mine}`;
      throw Object.assign(new Error(ERROR_TEXT.generic), { status: 401 });
    }
    document.cookie = "pa_token=; path=/; max-age=0";
    // Back to where they signed in: their business's own page, or /login.
    const target = signInPath();
    if (window.location.pathname !== target) {
      window.location.href = target;
    }
  }

  if (!res.ok) {
    let message = messageForStatus(res.status) ?? ERROR_TEXT.generic;
    try {
      const body = await res.json();
      message = body.message || message;
      if (Array.isArray(message)) message = message.join(", ");
    } catch {
      /* non-JSON error body */
    }
    // Keep the status on the error so friendlyError() can word it for people.
    throw Object.assign(new Error(message), { status: res.status });
  }

  if (picture) return (await res.blob()) as T;
  if (res.status === 204) return undefined as T;
  return res.json();
}
