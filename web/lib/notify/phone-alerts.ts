"use client";

// Alerts on this phone while the web app is closed (Web Push). The browser
// gives us a private address at its maker's push service; our server sends
// alerts there and public/sw.js shows them. See docs/NOTIFICATIONS.md.
import { getLang } from "@/lib/i18n";
import { apiBase } from "@/lib/staff/qr-live";
import { sharedTablet, windowPersonId } from "@/lib/window-session";

export type PhoneApp = "dashboard" | "cashier" | "waiter" | "kitchen";
export type PhoneState = "on" | "off" | "blocked" | "iphone-home-screen" | "not-possible";

/** "off" = the person switched it off here, so don't turn it on again by ourselves. */
const CHOICE_KEY = "qr_phone_alerts";

function choice(): string | null {
  try {
    return localStorage.getItem(CHOICE_KEY);
  } catch {
    return null;
  }
}

function saveChoice(v: "on" | "off") {
  try {
    localStorage.setItem(CHOICE_KEY, v);
  } catch {
    // private window: works for this visit
  }
}

const supported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** iPhones and iPads only allow it once the app is on the Home Screen. */
function iphoneInBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return apple && !window.matchMedia("(display-mode: standalone)").matches;
}

export function phoneState(): PhoneState {
  if (!supported()) return iphoneInBrowser() ? "iphone-home-screen" : "not-possible";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && choice() !== "off" ? "on" : "off";
}

/** The platform admin looking at a business must not get that owner's alerts. */
const isPlatformAdminVisit = () => /(?:^|; )pa_admin_token=[^;]/.test(document.cookie);

async function call(path: string, bearer: string, body?: unknown) {
  const res = await fetch(`${apiBase()}/notifications/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", "X-App-Client": "tauri-pos-app", Authorization: `Bearer ${bearer}` },
    body: body === undefined ? undefined : JSON.stringify(body),
    keepalive: body !== undefined,
  });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as { data?: { key?: string } };
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const raw = atob(key.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(a: ArrayBuffer | null, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.length) return false;
  const x = new Uint8Array(a);
  return b.every((v, i) => v === x[i]);
}

// One change at a time: signing in right after signing out must not end with
// the sign-out's clean-up removing the new person's alerts.
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn, fn);
  queue = p.catch(() => undefined);
  return p;
}

/** Sign this browser up for the signed-in person. Permission is already given. */
async function signUp(bearer: string, app: PhoneApp): Promise<void> {
  await navigator.serviceWorker.register("/sw.js");
  const reg = await navigator.serviceWorker.ready;
  const key = keyBytes((await call("phone-key", bearer)).data?.key ?? "");
  let sub = await reg.pushManager.getSubscription();
  // The server has new keys: the old sign-up can't work any more.
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = sub.toJSON();
  // A tablet that keeps several people (each in their own app icon): the
  // others keep getting their alerts here too.
  const shared = !!windowPersonId() && sharedTablet();
  await call("phones", bearer, { endpoint, keys, language: getLang(), app, shared });
}

/** On every visit: keep the sign-up fresh (new person, new language, new keys). */
export async function keepPhoneAlerts(bearer: string, app: PhoneApp): Promise<void> {
  if (phoneState() !== "on" || isPlatformAdminVisit()) return;
  await inOrder(() => signUp(bearer, app));
}

/** From a tap: ask the phone for permission, then sign up. */
export async function turnOnPhoneAlerts(bearer: string, app: PhoneApp): Promise<PhoneState> {
  const answer = await Notification.requestPermission();
  if (answer !== "granted") return phoneState();
  await inOrder(() => signUp(bearer, app));
  saveChoice("on");
  return phoneState();
}

async function signOff(bearer: string | null, keepBrowser = false) {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  // Either one is enough to stop the alerts; do both in case one fails.
  const told = bearer ? call("phones/remove", bearer, { endpoint: sub.endpoint }).catch(() => undefined) : null;
  // Others on this tablet still get their alerts through the same sign-up.
  if (keepBrowser && bearer) {
    await told;
    return;
  }
  await sub.unsubscribe();
  await told;
}

export async function turnOffPhoneAlerts(bearer: string): Promise<void> {
  saveChoice("off");
  await inOrder(() => signOff(bearer));
}

/**
 * Signing out: this phone stops getting the person's alerts. keepBrowser: a
 * shared tablet where others are still signed in, so only this person stops.
 */
export function stopPhoneAlerts(bearer: string | null, keepBrowser = false): void {
  if (!supported()) return;
  void inOrder(() => signOff(bearer, keepBrowser)).catch(() => undefined);
}

export async function testPhoneAlert(bearer: string): Promise<void> {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) throw new Error("not signed up");
  await call("phones/test", bearer, { endpoint: sub.endpoint });
}

/** Answer public/sw.js when it asks "does this page ring for this alert itself?" */
export function answerPhone(rings: (kind: string) => boolean): () => void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => undefined;
  const onMessage = (e: MessageEvent) => {
    if (e.data?.type === "alert-shown-here?") e.ports[0]?.postMessage(rings(String(e.data.kind)));
  };
  navigator.serviceWorker.addEventListener("message", onMessage);
  navigator.serviceWorker.startMessages();
  return () => navigator.serviceWorker.removeEventListener("message", onMessage);
}
