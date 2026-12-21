"use client";

// Staff side of QR ordering (web cashier + waiter portals): the branch's live
// order socket for "new QR order" and guest assist requests, with a polling
// fallback, plus the small REST calls those screens need.
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { API_BASE } from "@/lib/api";
import { announce, unlockAlertSound } from "@/lib/notify/alert-sound";

export type AssistType = "call_waiter" | "request_bill";

export interface AssistRequest {
  id: string;
  type: AssistType;
  table_number: number;
  table_label: string | null;
  /** The table's assigned waiter (null when nobody is assigned). */
  waiter_id: string | null;
  waiter_name: string | null;
  order_numbers: number[];
  created_at: string;
}

export interface StaffAuth {
  deviceToken: string | null;
  /** Waiter portal JWT; the cashier portal has none (device token only). */
  bearer?: string | null;
}

/** A new order as pushed on the socket — only the fields the alert needs. */
export interface PushedOrder {
  id: string;
  source?: string | null;
  order_number?: number | null;
  table_number?: number | null;
  /** The table's assigned waiter, when there is one. */
  waiter_id?: string | null;
  employee_name?: string | null;
  meta?: Record<string, unknown> | null;
}

export interface OpenQrOrder {
  id: string;
  source?: string;
  order_number?: number | null;
  table_number?: number | null;
  total_amount?: number | null;
  created_at?: string | null;
  status?: string;
  waiter_id?: string | null;
  employee_name?: string | null;
  meta?: Record<string, unknown> | null;
  items?: Array<{ quantity?: number; menu_item_name?: string; name?: string; note?: string | null }>;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1"]);

/** Same LAN rule as the guest app: a phone can't reach "localhost". */
export function apiBase(): string {
  try {
    const u = new URL(API_BASE);
    if (typeof window !== "undefined" && LOOPBACK.has(u.hostname) && !LOOPBACK.has(window.location.hostname)) {
      u.hostname = window.location.hostname;
      return u.toString().replace(/\/+$/, "");
    }
  } catch {
    // fall through
  }
  return API_BASE.replace(/\/+$/, "");
}

function headers(auth: StaffAuth): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-App-Client": "tauri-pos-app",
    ...(auth.deviceToken ? { "x-device-token": auth.deviceToken } : {}),
    ...(auth.bearer ? { Authorization: `Bearer ${auth.bearer}` } : {}),
  };
}

export const qrStaffApi = {
  async assistRequests(auth: StaffAuth): Promise<AssistRequest[]> {
    const res = await fetch(`${apiBase()}/orders/assist-requests`, { headers: headers(auth) });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { data?: { requests?: AssistRequest[] } };
    return body.data?.requests ?? [];
  },
  async dismissAssist(auth: StaffAuth, id: string): Promise<void> {
    await fetch(`${apiBase()}/orders/assist-requests/${encodeURIComponent(id)}/dismiss`, {
      method: "POST",
      headers: headers(auth),
    });
  },
  /** The branch's open (unpaid, not cancelled) QR orders, newest first. */
  async openQrOrders(auth: StaffAuth): Promise<OpenQrOrder[]> {
    const res = await fetch(`${apiBase()}/orders/cashier-queue`, { headers: headers(auth) });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { data?: { orders?: OpenQrOrder[] } | OpenQrOrder[] };
    const list = Array.isArray(body.data) ? body.data : (body.data?.orders ?? []);
    return list.filter((o) => o.source === "qr");
  },
  async accept(auth: StaffAuth, orderId: string): Promise<void> {
    const res = await fetch(`${apiBase()}/orders/${encodeURIComponent(orderId)}/accept`, {
      method: "POST",
      headers: headers(auth),
    });
    if (!res.ok) throw new Error(String(res.status));
  },
};

/**
 * Ring for a new QR order or guest request: chime and phone
 * vibration, as this device's alert settings allow (see lib/notify).
 */
export function playChime(): void {
  announce();
}

const POLL_MS = 15_000;

/** Sent when a kitchen/bar tablet taps "Ready" (backend modules/screens). */
export interface OrderReady {
  order_id: string;
  order_number: number | null;
  table_number: number | null;
  waiter_id: string | null;
  screen_name: string;
}

/**
 * Live QR feed for staff screens: calls `onQrOrder` for each new QR order and
 * keeps the list of open guest requests current (socket first, poll fallback).
 */
export function useQrStaffFeed(
  auth: StaffAuth,
  onQrOrder: (order: PushedOrder) => void,
  /** Chime only for requests this screen cares about (e.g. a waiter's own tables). */
  shouldAlert?: (request: AssistRequest) => boolean,
  /** The kitchen/bar tablet said an order is ready. */
  onReady?: (ready: OrderReady) => void,
) {
  const [requests, setRequests] = useState<AssistRequest[]>([]);
  const onQrOrderRef = useRef(onQrOrder);
  const shouldAlertRef = useRef(shouldAlert);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onQrOrderRef.current = onQrOrder;
    shouldAlertRef.current = shouldAlert;
    onReadyRef.current = onReady;
  }, [onQrOrder, shouldAlert, onReady]);
  const connected = useRef(false);
  const { deviceToken, bearer } = auth;

  const refresh = useCallback(async () => {
    if (!deviceToken) return;
    try {
      setRequests(await qrStaffApi.assistRequests({ deviceToken, bearer }));
    } catch {
      // keep what we have
    }
  }, [deviceToken, bearer]);

  useEffect(() => {
    if (!deviceToken) return;
    unlockAlertSound();
    let socket: Socket | null = null;
    try {
      socket = io(`${new URL(apiBase()).origin}/orders`, {
        auth: { deviceToken },
        transports: ["websocket", "polling"],
      });
      socket.on("connect", () => {
        connected.current = true;
        void refresh();
      });
      socket.on("disconnect", () => {
        connected.current = false;
      });
      socket.on("new_order", (payload: { order?: PushedOrder }) => {
        if (payload?.order?.source === "qr") onQrOrderRef.current(payload.order);
      });
      socket.on("assist_request", (payload: { request?: AssistRequest }) => {
        const r = payload?.request;
        if (!r) return;
        setRequests((prev) => [...prev.filter((x) => !(x.table_number === r.table_number && x.type === r.type)), r]);
        if (!shouldAlertRef.current || shouldAlertRef.current(r)) {
          playChime();
        }
      });
      socket.on("order_ready", (payload: OrderReady) => {
        if (payload?.order_id) onReadyRef.current?.(payload);
      });
      socket.on("assist_dismissed", (payload: { id?: string }) => {
        setRequests((prev) => prev.filter((x) => x.id !== payload?.id));
      });
    } catch {
      connected.current = false;
    }
    const kick = window.setTimeout(() => void refresh(), 0);
    const poll = window.setInterval(() => {
      if (!connected.current) void refresh();
    }, POLL_MS);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(poll);
      socket?.close();
      connected.current = false;
    };
  }, [deviceToken, refresh]);

  const dismiss = useCallback(
    async (id: string) => {
      setRequests((prev) => prev.filter((x) => x.id !== id));
      await qrStaffApi.dismissAssist({ deviceToken, bearer }, id);
    },
    [deviceToken, bearer],
  );

  return { requests, dismiss, refresh };
}

/** QR-order facts staff screens show, read from an order row. */
export function qrOrderInfo(order: { source?: unknown; meta?: unknown; table_number?: unknown; employee_name?: unknown }) {
  const isQr = order.source === "qr";
  const meta = (order.meta ?? {}) as { printed_at?: unknown; awaiting_accept?: unknown; qr_table_label?: unknown };
  return {
    isQr,
    // QR orders are attributed to the table's assigned waiter (employee_name).
    waiterName: typeof order.employee_name === "string" && order.employee_name ? order.employee_name : null,
    notPrinted: isQr && !meta.printed_at,
    awaitingAccept: isQr && meta.awaiting_accept === true,
    tableLabel: typeof meta.qr_table_label === "string" ? meta.qr_table_label : null,
  };
}

/** "just now", "5 min ago", "2 h ago", "1 day ago" — how long since `iso`. */
export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "";
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "1 day ago" : `${d} days ago`;
}
