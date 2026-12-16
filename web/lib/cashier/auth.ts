import { stopPhoneAlerts } from "@/lib/notify/phone-alerts";
import { API_BASE } from "@/lib/api";
import { getDeviceToken } from "@/lib/cashier/device";
import { messageForStatus } from "@/lib/errors";

export type CashierUser = {
  id: string;
  username: string;
  role: string;
  full_name?: string;
  // Departments (order item main_category slugs) this cashier is attached to.
  // Empty = unattached → sees all orders and settles the whole order.
  departments: string[];
  // Days of past history this cashier may view, from the owner's per-role config
  // (null/absent = unlimited). This portal uses a device token (no JWT role), so
  // the backend can't scope it — it's enforced client-side from this value.
  history_lookback_days?: number | null;
};

const USER_KEY = "cp_user";
const TOKEN_COOKIE = "cp_token";

// Only cashiers may use this portal. Confirming payments is a cashier function.
const ALLOWED_ROLES = ["cashier"];

// Cashiers sign in with their name + password (`/auth/staff-login`). The
// device's x-device-token says which branch this browser belongs to; the
// sign-in token that comes back says WHO is at the till, and is sent with
// every request (see lib/cashier/api.ts). A copied device token alone opens
// nothing.
export async function cashierLogin(
  name: string,
  password: string,
): Promise<CashierUser> {
  const res = await fetch(`${API_BASE}/auth/staff-login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-App-Client": "tauri-pos-app",
      ...(getDeviceToken() ? { "x-device-token": getDeviceToken()! } : {}),
    },
    body: JSON.stringify({ name, password }),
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
  if (!ALLOWED_ROLES.includes(data.user?.role)) {
    throw new Error("This page is for cashiers only.");
  }

  const user: CashierUser = {
    ...data.user,
    departments: Array.isArray(data.user?.departments)
      ? data.user.departments
      : [],
  };

  const token = data?.token?.access_token;
  if (token) {
    // Same attribute handling as the waiter and back-office sessions.
    const secure =
      typeof window !== "undefined" && window.location.protocol === "https:"
        ? " Secure;"
        : "";
    document.cookie = `${TOKEN_COOKIE}=${encodeURIComponent(token)}; path=/; max-age=${12 * 3600}; SameSite=Lax;${secure}`;
  }
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  return user;
}

export function cashierLogout() {
  stopPhoneAlerts(getCashierToken());
  document.cookie = `${TOKEN_COOKIE}=; path=/; max-age=0`;
  localStorage.removeItem(USER_KEY);
}

export function getCashierToken(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${TOKEN_COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export function getCashierUser(): CashierUser | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
}

/** Keep the saved sections in step with what the owner set on the Staff page. */
export function saveCashierSections(sections: string[]): CashierUser | null {
  const user = getCashierUser();
  if (!user) return null;
  const next = { ...user, departments: sections };
  localStorage.setItem(USER_KEY, JSON.stringify(next));
  return next;
}

export function isCashierAuthenticated(): boolean {
  return !!getCashierUser();
}
