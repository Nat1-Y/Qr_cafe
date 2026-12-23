"use client";

// The signed-in person's alerts (the bell): loaded from the server, pushed live
// on the /notifications socket, with a slow poll when the socket is down. A
// new alert rings and vibrates (see alert-sound.ts).
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { apiBase } from "@/lib/staff/qr-live";
import { announce, unlockAlertSound } from "./alert-sound";
import { answerPhone } from "./phone-alerts";
import { emitAlert, linkIsHere, onAlertsSeen } from "./alert-events";

export interface AppNotification {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  created_at: string;
  read: boolean;
}

const POLL_MS = 30_000;
const URGENT_KINDS = new Set(["transfer", "buying"]);
/**
 * Store and purchase requests ring again every minute (4 more times at most)
 * until the person opens the alert or the page it points to.
 */
const NAG_KINDS = new Set(["transfer", "buying"]);
const NAG_EVERY_MS = 60_000;
const NAG_TIMES = 4;
const NAG_FOR_MS = 15 * 60_000;
/** Guest alerts that only the cashier and waiter home ring for. */
const FLOOR_KINDS = new Set(["qr_order", "assist"]);

function headers(bearer: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-App-Client": "tauri-pos-app",
    Authorization: `Bearer ${bearer}`,
  };
}

export function useNotifications(
  bearer: string | null,
  onNew?: (n: AppNotification) => void,
  /** This page also rings for QR orders and guest calls (cashier and waiter home). */
  ringsForGuests = false,
) {
  const [items, setItems] = useState<AppNotification[]>([]);
  const seen = useRef<Set<string>>(new Set());
  const loaded = useRef(false);
  const connected = useRef(false);
  const onNewRef = useRef(onNew);
  useEffect(() => {
    onNewRef.current = onNew;
  }, [onNew]);

  const fresh = useCallback((n: AppNotification) => {
    announce(URGENT_KINDS.has(n.kind) ? "urgent" : "normal");
    onNewRef.current?.(n);
    emitAlert({ kind: n.kind, link: n.link });
  }, []);

  const load = useCallback(async () => {
    if (!bearer) return;
    try {
      const res = await fetch(`${apiBase()}/notifications`, { headers: headers(bearer) });
      if (!res.ok) return;
      const body = (await res.json()) as { data?: { notifications?: AppNotification[] } };
      const list = body.data?.notifications ?? [];
      // Alerts that came while the socket was down still ring once.
      if (loaded.current) {
        const newest = list.filter((n) => !n.read && !seen.current.has(n.id));
        if (newest.length) fresh(newest[0]);
      }
      list.forEach((n) => seen.current.add(n.id));
      loaded.current = true;
      setItems(list);
    } catch {
      // keep what we have
    }
  }, [bearer, fresh]);

  useEffect(() => {
    if (!bearer) return;
    unlockAlertSound();
    let socket: Socket | null = null;
    try {
      socket = io(`${new URL(apiBase()).origin}/notifications`, {
        auth: { token: bearer },
        transports: ["websocket", "polling"],
      });
      socket.on("connect", () => {
        connected.current = true;
        void load();
      });
      socket.on("disconnect", () => {
        connected.current = false;
      });
      socket.on("notification", (payload: { notification?: AppNotification }) => {
        const n = payload?.notification;
        if (!n || seen.current.has(n.id)) return;
        seen.current.add(n.id);
        setItems((prev) => [n, ...prev].slice(0, 40));
        fresh(n);
      });
      socket.on("notifications_read", (payload: { ids?: string[] | "all" }) => {
        const ids = payload?.ids;
        setItems((prev) =>
          prev.map((n) => (ids === "all" || (Array.isArray(ids) && ids.includes(n.id)) ? { ...n, read: true } : n)),
        );
      });
    } catch {
      connected.current = false;
    }
    const kick = window.setTimeout(() => void load(), 0);
    const poll = window.setInterval(() => {
      if (!connected.current) void load();
    }, POLL_MS);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(poll);
      socket?.close();
      connected.current = false;
    };
  }, [bearer, load, fresh]);

  const markRead = useCallback(
    async (ids?: string[]) => {
      if (!bearer) return;
      setItems((prev) => prev.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)));
      try {
        await fetch(`${apiBase()}/notifications/read`, {
          method: "POST",
          headers: headers(bearer),
          body: JSON.stringify(ids ? { ids } : {}),
        });
      } catch {
        // the next load fixes it
      }
    },
    [bearer],
  );

  // The phone asks open pages before it shows an alert itself. When this page
  // is live it rings on its own, so the phone stays quiet (see public/sw.js).
  useEffect(() => {
    if (!bearer) return;
    return answerPhone((kind) => connected.current && (!FLOOR_KINDS.has(kind) || ringsForGuests));
  }, [bearer, ringsForGuests]);

  // Being on the page an alert points to counts as reading it.
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => {
    if (!bearer) return;
    return onAlertsSeen((path) => {
      const ids = itemsRef.current.filter((n) => !n.read && linkIsHere(n.link, path)).map((n) => n.id);
      if (ids.length) void markRead(ids);
    });
  }, [bearer, markRead]);

  // Ring again for requests nobody has looked at yet.
  const nagged = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    if (!bearer) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      const due = itemsRef.current.find(
        (n) =>
          !n.read &&
          NAG_KINDS.has(n.kind) &&
          now - new Date(n.created_at).getTime() < NAG_FOR_MS &&
          (nagged.current.get(n.id) ?? 0) < NAG_TIMES &&
          !linkIsHere(n.link, window.location.pathname),
      );
      if (!due) return;
      nagged.current.set(due.id, (nagged.current.get(due.id) ?? 0) + 1);
      announce("urgent");
    }, NAG_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [bearer]);

  const unread = items.filter((n) => !n.read).length;
  return { items, unread, markRead, reload: load };
}
