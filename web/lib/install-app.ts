// Installing the web app on a phone (Android Chrome's "Install app").
//
// A website can never install itself: the browser always asks the person.
// Chrome gives the page one "beforeinstallprompt" event when it is willing to
// install, and the page may show that question when the person taps a button.
// The event can come early, so it is caught here as soon as this file loads
// (the waiter app loads it at start) and kept until a button asks for it.
// iPhone Safari has no such event: there the person uses Share → Add to Home
// Screen themselves.

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

let waiting: InstallEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((fn) => fn());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    // Keep Chrome's own small bar away: our button asks instead.
    e.preventDefault();
    waiting = e as InstallEvent;
    tell();
  });
  window.addEventListener("appinstalled", () => {
    waiting = null;
    installed = true;
    tell();
  });
}

export type InstallState = "ask" | "iphone" | "menu" | "installed" | "app";

/** Opened from the app icon (not from a browser tab). */
export function openedAsApp(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: fullscreen)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

const isIphone = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  // iPads say "Macintosh" but have a touch screen.
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/**
 * What the page can offer: "ask" = Chrome will show its install question;
 * "iphone" = show the Share → Add to Home Screen steps; "menu" = the browser
 * hasn't offered (yet), so point at its menu; "installed" = just installed;
 * "app" = already running as the installed app, show nothing.
 */
export function installState(): InstallState {
  if (typeof window === "undefined" || openedAsApp()) return "app";
  if (installed) return "installed";
  if (waiting) return "ask";
  return isIphone() ? "iphone" : "menu";
}

export function onInstallChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Shows the browser's install question. True when the person said yes. */
export async function askToInstall(): Promise<boolean> {
  const e = waiting;
  if (!e) return false;
  // Chrome lets each event be shown only once.
  waiting = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  if (outcome === "accepted") installed = true;
  tell();
  return outcome === "accepted";
}

/** Chrome needs the app's service worker before it offers to install. */
export function readyToInstall(): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
}
