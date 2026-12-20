import { stopPhoneAlerts } from "@/lib/notify/phone-alerts";
import { API_BASE } from "@/lib/api";
import { getDeviceToken } from "@/lib/waiter/device";
import { messageForStatus } from "@/lib/errors";
import { forgetWaiter } from "@/lib/waiter/memory";

export type WaiterUser = {
  id: string;
  username: string;
  role: string;
  full_name?: string;
  // Days of past order history this waiter may view, from the owner's per-role
  // config (null/absent = unlimited). Enforced client-side (device-token portal
  // with no JWT role), floored on the order-history query.
  history_lookback_days?: number | null;
};

const TOKEN_COOKIE = "wp_token";
const USER_KEY = "wp_user";
// Matches how long the server keeps a waiter signed in on their own phone.
const SIGNED_IN_SECONDS = 365 * 24 * 3600;

// Roles allowed to use the waiter portal. Kept narrow on purpose — this device
// is meant for floor staff taking table orders.
const ALLOWED_ROLES = ["cafe_waiter"];

// Mirrors the desktop POS login: floor staff pick their name and tap a 4-digit
// PIN. We send the enrolled device token (added by the caller's fetch headers is
// not needed here — pin-login resolves the user by name within the device's
// business via the x-device-token header below).
export async function waiterLogin(
  name: string,
  pin: string,
): Promise<WaiterUser> {
  const res = await fetch(`${API_BASE}/auth/pin-login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-App-Client": "tauri-pos-app",
      ...(getDeviceToken() ? { "x-device-token": getDeviceToken()! } : {}),
    },
    body: JSON.stringify({ name, pin }),
  });

  if (!res.ok) {
    let message =
      res.status === 401
        ? "Wrong name or PIN. Please try again."
        : (messageForStatus(res.status) ?? "Couldn't sign in. Please try again.");
    try {
      const body = await res.json();
      if (body?.message) message = body.message;
      if (Array.isArray(message)) message = message.join(", ");
    } catch {
      /* non-JSON error body */
    }
    throw new Error(message);
  }

  const data = await res.json();
  const token = data?.token?.access_token;
  if (!token) throw new Error("Couldn't sign in. Please try again.");

  if (!ALLOWED_ROLES.includes(data.user?.role)) {
    throw new Error("This page is for waiters only.");
  }

  saveToken(token);
  localStorage.setItem(USER_KEY, JSON.stringify(data.user));
  return data.user;
}

// The token is kept twice: proxy.ts needs the cookie, but iPhones delete such
// cookies after 7 days, so a copy in localStorage brings it back.
function saveToken(token: string) {
  try {
    localStorage.setItem(TOKEN_COOKIE, token);
  } catch {
    // storage full or blocked: the cookie still works
  }
  // Mobile Safari/Chrome drop SameSite=Lax cookies set from JS over HTTPS unless
  // `Secure` is present, which made a fresh tab look logged out. Match the
  // attribute handling used for the back-office session in lib/auth.ts.
  const secure =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? " Secure;"
      : "";
  document.cookie = `${TOKEN_COOKIE}=${encodeURIComponent(token)}; path=/; max-age=${SIGNED_IN_SECONDS}; SameSite=Lax;${secure}`;
}

/** On every start: bring back whichever copy of the sign-in the phone lost. */
export function keepWaiterSignedIn() {
  const token = getWaiterToken();
  if (token) saveToken(token);
}

export function waiterLogout() {
  stopPhoneAlerts(getWaiterToken());
  document.cookie = `${TOKEN_COOKIE}=; path=/; max-age=0`;
  localStorage.removeItem(TOKEN_COOKIE);
  localStorage.removeItem(USER_KEY);
  forgetWaiter();
}

export function getWaiterToken(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(
    new RegExp(`(?:^|; )${TOKEN_COOKIE}=([^;]+)`),
  );
  if (m) return decodeURIComponent(m[1]);
  try {
    return localStorage.getItem(TOKEN_COOKIE);
  } catch {
    return null;
  }
}

export function getWaiterUser(): WaiterUser | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
}

// Persist an updated waiter user (e.g. after editing their profile) so the
// cached session reflects the new name/username on the next render.
export function setWaiterUser(user: WaiterUser): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function isWaiterAuthenticated(): boolean {
  return !!getWaiterToken() && !!getWaiterUser();
}
