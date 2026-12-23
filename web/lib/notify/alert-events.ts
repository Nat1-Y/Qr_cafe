"use client";

// A tiny message line between the bell and the pages: when a new alert
// comes, open pages can load their list again; when a person is on the page
// an alert points to, the bell marks it read (and stops ringing it again).
import { useEffect, useRef } from "react";

const ALERT_EVENT = "qr:alert";
const SEEN_EVENT = "qr:alerts-seen";

export type AlertNews = { kind: string; link: string | null };

/** The bell tells open pages about a new alert. */
export function emitAlert(n: AlertNews): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<AlertNews>(ALERT_EVENT, { detail: n }));
}

/** The page at this address is in front of the person now. */
export function alertsSeen(path: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<string>(SEEN_EVENT, { detail: path }));
}

export function onAlertsSeen(fn: (path: string) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<string>).detail);
  window.addEventListener(SEEN_EVENT, h);
  return () => window.removeEventListener(SEEN_EVENT, h);
}

/** Does an alert's link belong to this page? */
export function linkIsHere(link: string | null, path: string): boolean {
  if (!link) return false;
  const l = link.split("?")[0].replace(/\/$/, "");
  const p = path.split("?")[0].replace(/\/$/, "");
  return p === l;
}

/**
 * Keep a list fresh: load it again when an alert of these kinds comes, and
 * every 30 seconds while the screen is on. Alerts for this page count as seen.
 */
export function useLiveRefresh(reload: () => unknown, kinds: string[] = ["transfer", "buying"], everyMs = 30_000): void {
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);
  const kindsKey = kinds.join(",");

  useEffect(() => {
    const wanted = new Set(kindsKey.split(","));
    const here = () => window.location.pathname;
    alertsSeen(here());
    const onAlert = (e: Event) => {
      const n = (e as CustomEvent<AlertNews>).detail;
      if (!n || !wanted.has(n.kind)) return;
      void reloadRef.current();
      alertsSeen(here());
    };
    window.addEventListener(ALERT_EVENT, onAlert);
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") void reloadRef.current();
    }, everyMs);
    const onShow = () => {
      if (document.visibilityState === "visible") {
        void reloadRef.current();
        alertsSeen(here());
      }
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      window.removeEventListener(ALERT_EVENT, onAlert);
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [kindsKey, everyMs]);
}
