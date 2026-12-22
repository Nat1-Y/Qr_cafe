// Device enrollment for the web waiter portal.
//
// Mirrors the desktop app's device-token flow, but persists in localStorage
// instead of SQLite. On first run an operator redeems a one-time enrollment
// code (minted by an owner/platform admin for a branch) via POST /devices/enroll
// for a long-lived token. That token is stored here and attached as the
// `x-device-token` header on every waiter API request so the backend pins this
// device to its branch (see backend TenantMiddleware).

import { API_BASE } from "@/lib/api";
import { setupFromText, setupToText } from "@/lib/waiter/setup-text";

export interface DeviceEnrollment {
  token: string;
  businessId: string;
  branchId: string;
  deviceName?: string | null;
  enrolledAt: string;
}

const STORAGE_KEY = "wp_device";

// The set-up is kept in three places, so a phone that loses one still has it:
// localStorage, a cookie with the same name, and the installed app's own
// start address (app/waiter.webmanifest puts it there, after the #). The last
// one even survives "clear browsing data".
export function getDeviceEnrollment(): DeviceEnrollment | null {
  if (typeof window === "undefined") return null;
  return readSaved() ?? readCookieCopy();
}

function readSaved(): DeviceEnrollment | null {
  try {
    const d = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return d?.token ? d : null;
  } catch {
    return null;
  }
}

function readCookieCopy(): DeviceEnrollment | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${STORAGE_KEY}=([^;]+)`));
  return m ? setupFromText(m[1]) : null;
}

/** On every start: bring a lost copy back, and ask the phone to keep them all. */
export function keepDeviceEnrollment(): void {
  const fromIcon = /^#phone=(.+)$/.exec(window.location.hash);
  const found = getDeviceEnrollment() ?? (fromIcon ? setupFromText(fromIcon[1]) : null);
  if (fromIcon) {
    // Not left in the address, where it could be shared by mistake.
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }
  if (!found) return;
  setDeviceEnrollment(found);
  void navigator.storage?.persist?.().catch(() => undefined);
}

export function getDeviceToken(): string | null {
  return getDeviceEnrollment()?.token ?? null;
}

export function isDeviceEnrolled(): boolean {
  return !!getDeviceEnrollment()?.token;
}

export function setDeviceEnrollment(enrollment: DeviceEnrollment): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(enrollment));
  } catch {
    // storage full or blocked: the cookie copy still works
  }
  const secure = window.location.protocol === "https:" ? " Secure;" : "";
  // 400 days is the longest a browser keeps a cookie; every start renews it.
  document.cookie = `${STORAGE_KEY}=${setupToText(enrollment)}; path=/; max-age=${400 * 24 * 3600}; SameSite=Lax;${secure}`;
  refreshInstallLink();
}

/**
 * Make the browser read the install file again, this time with cookies, so the
 * installed app carries this phone's set-up.
 */
function refreshInstallLink(): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!link) return;
  link.crossOrigin = "use-credentials";
  link.setAttribute("href", link.getAttribute("href") ?? "/waiter.webmanifest");
}

export function clearDeviceEnrollment(): void {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(MY_WAITER_KEY);
  document.cookie = `${STORAGE_KEY}=; path=/; max-age=0`;
}

// ─── A waiter's own phone (set up with their personal sign-in QR) ──────────

/** The waiter whose phone this is: the sign-in page opens on their PIN. */
export type MyWaiter = { id: string; name: string };
const MY_WAITER_KEY = "wp_me";

export function getMyWaiter(): MyWaiter | null {
  if (typeof window === "undefined") return null;
  try {
    const w = JSON.parse(localStorage.getItem(MY_WAITER_KEY) || "null");
    return w?.id && w?.name ? w : null;
  } catch {
    return null;
  }
}

export function forgetMyWaiter(): void {
  try {
    localStorage.removeItem(MY_WAITER_KEY);
  } catch {
    /* storage blocked */
  }
}

/** The code inside a personal sign-in QR (a link ending in #<code>), or null. */
export function waiterCodeFrom(text: string): string | null {
  const m = /#([0-9a-f-]{36}\.[A-Za-z0-9_-]{32})$/.exec(text.trim());
  return m ? m[1] : null;
}

/**
 * A waiter scanned their own sign-in QR: set this phone up for their branch
 * and remember whose phone it is. The code works once; it never signs anyone
 * in by itself, the PIN is still needed.
 */
export async function setUpMyPhone(code: string): Promise<MyWaiter> {
  const res = await fetch(`${API_BASE}/devices/person-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-App-Client": "tauri-pos-app" },
    body: JSON.stringify({ code }),
  });
  let body: {
    token?: string;
    business_id: string;
    branch_id: string;
    user?: { id: string; full_name: string };
    message?: string | string[];
  } | null = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok || !body?.token || !body?.user?.id) {
    const message = body?.message || "This QR code is old or was already used. Ask your manager for a new one.";
    throw new Error(Array.isArray(message) ? message.join(", ") : message);
  }
  const me: MyWaiter = { id: body.user.id, name: body.user.full_name };
  setDeviceEnrollment({
    token: body.token,
    businessId: body.business_id,
    branchId: body.branch_id,
    deviceName: me.name,
    enrolledAt: new Date().toISOString(),
  });
  localStorage.setItem(MY_WAITER_KEY, JSON.stringify(me));
  return me;
}

interface EnrollResponse {
  token: string;
  business_id: string;
  branch_id: string;
}

/**
 * Redeems a one-time enrollment code for a long-lived device token and persists
 * it. After this resolves, every subsequent waiter API call carries the device's
 * x-device-token header.
 */
export async function enrollDevice(
  code: string,
  deviceName?: string,
): Promise<DeviceEnrollment> {
  const trimmed = code.trim();
  if (!trimmed) throw new Error("Enter the setup code.");

  const res = await fetch(`${API_BASE}/devices/enroll`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-App-Client": "tauri-pos-app",
    },
    body: JSON.stringify({
      code: trimmed,
      device_name: deviceName?.trim() || undefined,
      // A browser, not the till app: its requests also need a signed-in person.
      kind: "web",
    }),
  });

  if (!res.ok) {
    let message = "That setup code is wrong. Check it and try again.";
    try {
      const body = await res.json();
      message = body.message || message;
      if (Array.isArray(message)) message = message.join(", ");
    } catch {
      /* non-JSON error body */
    }
    throw new Error(message);
  }

  const data: EnrollResponse = await res.json();
  if (!data?.token) {
    throw new Error("That code didn't work. Check it and try again.");
  }

  const enrollment: DeviceEnrollment = {
    token: data.token,
    businessId: data.business_id,
    branchId: data.branch_id,
    deviceName: deviceName?.trim() || null,
    enrolledAt: new Date().toISOString(),
  };
  setDeviceEnrollment(enrollment);
  return enrollment;
}
