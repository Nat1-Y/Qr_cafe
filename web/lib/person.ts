// A person's own phone: set up by scanning their sign-in QR code (made on the
// Staff page), after which /branch/pin asks only for their PIN.
import { apiFetch } from "./api";
import { PERSON_KEY, setDeviceEnrollment } from "./device";
import { webBaseUrl } from "./business-link";

export type PhonePerson = { id: string; name: string; role: string };

/** Waiters and cashiers have their own sign-in pages, so no QR code for them. */
const OWN_APP_ROLES = new Set(["cafe_waiter", "waiter", "cashier", "cafe_cashier"]);
export const usesSignInQr = (role?: string | null) => !!role && !OWN_APP_ROLES.has(role);

/** What the QR code holds. After the # so the code never reaches server logs. */
export const signInQrUrl = (code: string) => `${webBaseUrl()}/branch/pin#${code}`;

/** The code inside a scanned sign-in QR (or this page's own #part), or null. */
export function personCodeFrom(text: string): string | null {
  const m = /#([0-9a-f-]{36}\.[A-Za-z0-9_-]{32})$/.exec(text.trim());
  return m ? m[1] : null;
}

export function getPhonePerson(): PhonePerson | null {
  if (typeof window === "undefined") return null;
  try {
    const p = JSON.parse(localStorage.getItem(PERSON_KEY) || "null");
    return p?.id ? p : null;
  } catch {
    return null;
  }
}

export function forgetPhonePerson() {
  localStorage.removeItem(PERSON_KEY);
}

/** Sets this phone up for the person the code belongs to. The code works once. */
export async function redeemPersonCode(code: string): Promise<PhonePerson> {
  const res = await apiFetch<{
    token: string;
    business_id: string;
    branch_id: string;
    user: { id: string; full_name: string; role: string };
  }>("/devices/person-code", { method: "POST", body: JSON.stringify({ code }) });
  setDeviceEnrollment({
    token: res.token,
    businessId: res.business_id,
    branchId: res.branch_id,
    deviceName: res.user.full_name,
    enrolledAt: new Date().toISOString(),
  });
  const person = { id: res.user.id, name: res.user.full_name, role: res.user.role };
  localStorage.setItem(PERSON_KEY, JSON.stringify(person));
  return person;
}
