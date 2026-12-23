// One tablet, several people, each in their own installed app icon (for
// example a storekeeper and the kitchen order tablet). Every icon opens its
// own window, and every window keeps ITS person's sign-in, so signing in on
// one icon never signs the other out.
//
// - Each person's sign-in is kept in localStorage under pa_people[id].session
//   (next to their device set-up, see lib/person.ts).
// - sessionStorage (one per window) says whose window this is.
// - The API client, the page guard and the device key read this window's own
//   sign-in. The pa_token cookie (what proxy.ts reads for page changes) is
//   switched to this window's person whenever the window comes to the front.
//
// No imports on purpose: lib/api.ts, lib/device.ts and lib/permissions.ts all
// read from here.

const PEOPLE_KEY = "pa_people";
const WINDOW_KEY = "pa_window_person";

export type KeptUser = { id: string; role: string; [key: string]: unknown };
export type KeptSession = { token: string; user: KeptUser };
type Entry = { person?: { id: string }; enrollment?: { token?: string }; session?: KeptSession };

const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
const inBrowser = () => typeof window !== "undefined";

function people(): Record<string, Entry> {
  try {
    const all = JSON.parse(localStorage.getItem(PEOPLE_KEY) || "null");
    return all && typeof all === "object" ? all : {};
  } catch {
    return {};
  }
}

function savePeople(all: Record<string, Entry>) {
  try {
    localStorage.setItem(PEOPLE_KEY, JSON.stringify(all));
  } catch {
    /* private mode */
  }
}

/** Seconds left in a sign-in token (0 = ran out or unreadable). */
function secondsLeft(token: string): number {
  try {
    const part = token.split(".")[1];
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const exp = JSON.parse(atob(b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), "=")))?.exp;
    if (typeof exp !== "number") return 365 * 24 * 3600;
    return Math.max(0, Math.floor(exp - Date.now() / 1000));
  } catch {
    return 0;
  }
}

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/** Whose app this window is, or null (an ordinary browser tab). */
export function windowPersonId(): string | null {
  if (!inBrowser()) return null;
  try {
    const id = sessionStorage.getItem(WINDOW_KEY);
    return isId(id) ? id : null;
  } catch {
    return null;
  }
}

export function setWindowPersonId(id: string | null) {
  try {
    if (id) sessionStorage.setItem(WINDOW_KEY, id);
    else sessionStorage.removeItem(WINDOW_KEY);
  } catch {
    /* private mode */
  }
}

/** This person's kept sign-in on this tablet, if it has not run out. */
export function keptSession(id: string): KeptSession | null {
  if (!inBrowser()) return null;
  const s = people()[id]?.session;
  return s?.token && s.user?.id === id && secondsLeft(s.token) > 0 ? s : null;
}

export function keepSession(id: string, token: string, user: KeptUser) {
  const all = people();
  if (!all[id]) return; // not set up on this tablet: nothing to keep it with
  all[id] = { ...all[id], session: { token, user } };
  savePeople(all);
}

export function dropSession(id: string) {
  const all = people();
  if (!all[id]?.session) return;
  delete all[id].session;
  savePeople(all);
}

/** Someone else on this tablet is still signed in (in their own app icon). */
export function othersSignedIn(id: string | null): boolean {
  return Object.keys(people()).some((other) => other !== id && !!keptSession(other));
}

/** More than one person is set up on this tablet. */
export function sharedTablet(): boolean {
  return inBrowser() && Object.keys(people()).length > 1;
}

/** This window's own sign-in (only in a person's own app window). */
export function windowSession(): (KeptSession & { id: string }) | null {
  const id = windowPersonId();
  const s = id ? keptSession(id) : null;
  return s && id ? { ...s, id } : null;
}

/** This window's own device set-up (only in a person's own app window). */
export function windowEnrollment<T = { token: string }>(): T | null {
  const id = windowPersonId();
  const e = id ? people()[id]?.enrollment : null;
  return e?.token ? (e as T) : null;
}

/**
 * Makes the browser-wide sign-in (cookie, saved user, device key) this
 * window's person again. Run when the window opens and comes to the front,
 * so page changes (checked by proxy.ts with the cookie) are for this person.
 */
export function applyWindowSession() {
  const id = windowPersonId();
  if (!id) return;
  try {
    let s = keptSession(id);
    // Signed in before sign-ins were kept per person: keep that one now.
    if (!s) {
      const token = readCookie("pa_token");
      const user = JSON.parse(localStorage.getItem("pa_user") || "null");
      if (token && user?.id === id && secondsLeft(token) > 0) {
        keepSession(id, token, user);
        s = keptSession(id);
      }
    }
    if (!s) return;
    const entry = people()[id];
    if (entry?.enrollment?.token) localStorage.setItem("pa_device", JSON.stringify(entry.enrollment));
    if (entry?.person) localStorage.setItem("pa_person", JSON.stringify(entry.person));
    if (readCookie("pa_token") !== s.token) {
      const secure = window.location.protocol === "https:" ? " Secure;" : "";
      document.cookie = `pa_token=${encodeURIComponent(s.token)}; path=/; max-age=${secondsLeft(s.token)}; SameSite=Lax;${secure}`;
    }
    if (JSON.parse(localStorage.getItem("pa_user") || "null")?.id !== id) {
      localStorage.setItem("pa_user", JSON.stringify(s.user));
    }
  } catch {
    /* private mode */
  }
}

let installed = false;
/** Keeps the browser-wide sign-in on the person whose window is in front. */
export function installWindowSessionSync() {
  if (installed || !inBrowser()) return;
  installed = true;
  applyWindowSession();
  const front = () => {
    if (document.visibilityState === "visible") applyWindowSession();
  };
  document.addEventListener("visibilitychange", front);
  window.addEventListener("focus", front);
  window.addEventListener("pageshow", front);
}
