// A person's own phone or tablet: set up by scanning their sign-in QR code
// (made on the Staff page), after which /branch/pin asks only for their PIN.
//
// One tablet can hold several people (for example 2–3 storekeepers). Each one
// scans their own QR code once and installs their own app icon, whose start
// address is /branch/pin?p=<their id>. All icons share the browser's storage,
// so only one person is signed in at a time: opening someone's icon signs the
// other person out and asks this person's PIN.
import { apiFetch } from "./api";
import { PERSON_KEY, getDeviceEnrollment, setDeviceEnrollment, type DeviceEnrollment } from "./device";
import { webBaseUrl } from "./business-link";
import { isTabletRole } from "./role-pages";

export type PhonePerson = { id: string; name: string; role: string };

/** Everyone set up on this phone/tablet, by person id. */
const PEOPLE_KEY = "pa_people";
type SavedPerson = { person: PhonePerson; enrollment: DeviceEnrollment };

/**
 * Whose app this window is. Each installed app icon is its own window, and
 * sessionStorage belongs to one window only, so this tells the windows apart.
 */
const WINDOW_KEY = "pa_window_person";

/** Cashiers have their own sign-in pages, so no QR code for them. */
const CASHIER_ROLES = new Set(["cashier", "cafe_cashier"]);
export const usesSignInQr = (role?: string | null) => !!role && !CASHIER_ROLES.has(role);

/**
 * What the QR code holds. After the # so the code never reaches server logs.
 * A waiter's code opens the waiter app; everyone else's the staff PIN page.
 */
export const signInQrUrl = (code: string, app?: "waiter" | "person") =>
  `${webBaseUrl()}${app === "waiter" ? "/waiter/enroll" : "/branch/pin"}#${code}`;

/** The code inside a scanned sign-in QR (or this page's own #part), or null. */
export function personCodeFrom(text: string): string | null {
  const m = /#([0-9a-f-]{36}\.[A-Za-z0-9_-]{32})$/.exec(text.trim());
  return m ? m[1] : null;
}

export const isPersonId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);

/** This person's own app address: their app icon opens here. */
export const personAppPath = (p: PhonePerson) =>
  `/branch/pin?p=${p.id}&n=${encodeURIComponent(p.name)}${isTabletRole(p.role) ? "&k=tablet" : ""}`;

function readPeople(): Record<string, SavedPerson> {
  try {
    const all = JSON.parse(localStorage.getItem(PEOPLE_KEY) || "null");
    return all && typeof all === "object" ? all : {};
  } catch {
    return {};
  }
}

function writePeople(all: Record<string, SavedPerson>) {
  localStorage.setItem(PEOPLE_KEY, JSON.stringify(all));
}

/** The person last used on this phone (the one the device key belongs to). */
export function getPhonePerson(): PhonePerson | null {
  if (typeof window === "undefined") return null;
  try {
    const p = JSON.parse(localStorage.getItem(PERSON_KEY) || "null");
    return p?.id ? p : null;
  } catch {
    return null;
  }
}

/** Everyone set up on this phone/tablet, in name order. */
export function phonePeople(): PhonePerson[] {
  if (typeof window === "undefined") return [];
  const all = readPeople();
  // Phones set up before several people were possible: keep that person.
  const old = getPhonePerson();
  const device = getDeviceEnrollment();
  if (old && device?.token && !all[old.id]) {
    all[old.id] = { person: old, enrollment: device };
    writePeople(all);
  }
  return Object.values(all)
    .map((s) => s.person)
    .filter((p) => p?.id)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Makes this person the one the phone works for. Returns null if not set up here. */
export function choosePhonePerson(id: string): PhonePerson | null {
  phonePeople(); // brings an older single set-up into the list
  const saved = readPeople()[id];
  if (!saved?.enrollment?.token) return null;
  setDeviceEnrollment(saved.enrollment);
  localStorage.setItem(PERSON_KEY, JSON.stringify(saved.person));
  return saved.person;
}

/** Takes one person off this phone (their device was removed by the owner). */
export function forgetPhonePerson(id: string) {
  const all = readPeople();
  delete all[id];
  writePeople(all);
  if (getPhonePerson()?.id === id) {
    localStorage.removeItem(PERSON_KEY);
    localStorage.removeItem("pa_device");
  }
}

export function windowPerson(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const id = sessionStorage.getItem(WINDOW_KEY);
    return isPersonId(id) ? id : null;
  } catch {
    return null;
  }
}

export function setWindowPerson(id: string | null) {
  try {
    if (id) sessionStorage.setItem(WINDOW_KEY, id);
    else sessionStorage.removeItem(WINDOW_KEY);
  } catch {
    /* private mode */
  }
}

/** Sets this phone up for the person the code belongs to. The code works once. */
export async function redeemPersonCode(code: string): Promise<PhonePerson> {
  const res = await apiFetch<{
    token: string;
    business_id: string;
    branch_id: string;
    user: { id: string; full_name: string; role: string };
  }>("/devices/person-code", { method: "POST", body: JSON.stringify({ code }) });
  const enrollment: DeviceEnrollment = {
    token: res.token,
    businessId: res.business_id,
    branchId: res.branch_id,
    deviceName: res.user.full_name,
    enrolledAt: new Date().toISOString(),
  };
  const person = { id: res.user.id, name: res.user.full_name, role: res.user.role };
  phonePeople(); // keep anyone already set up here
  const all = readPeople();
  all[person.id] = { person, enrollment };
  writePeople(all);
  choosePhonePerson(person.id);
  return person;
}
