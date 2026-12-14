import { t } from "@/i18n";
import { useState, useEffect, useRef, useCallback } from "react";
import api from "@/application";
import toast from "@/i18n/toast";
import { getActivePrinterName } from "@/pages/cashier/PrinterSettings";
import { getApproximateServerNow } from "@/shared/utils/serverTime";
import { orderSocket } from "@/infrastructure/realtime/order-socket";
import {
  persistServerOrders,
  persistServerItemAddition,
} from "@/infrastructure/adapters/orders.adapter";
import {
  hasOrderBeenPrintedHere,
  recordOrderPrintedHere,
} from "@/infrastructure/printing/printed-registry";
import { api as httpApi } from "@/infrastructure/api/http-client";
import { playChime } from "@/shared/utils/chime";
import {
  getDepartmentStations,
  getPrinterForDepartment,
} from "@/infrastructure/printing/printer-config";

/**
 * Tell the server every section's ticket for this order is out. Drives the
 * guest tracker's "In the kitchen" step and clears the web cashier's
 * "Not printed yet" badge. Best-effort: an order created offline (not on the
 * server yet) or a dropped request just means the badge clears later.
 */
const acknowledgePrinted = (orderId: unknown) => {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  httpApi.post(`/orders/${encodeURIComponent(String(orderId))}/printed-ack`).catch(() => {
    // not on the server yet / offline — nothing to do
  });
};

interface PrintingProps {
  refreshDashboardData: () => Promise<void>;
  // When false, the background engine (socket subscription and polling loop)
  // stays dormant. The interactive helpers (printOrderImmediately, testQzPrint)
  // remain callable. Used so only the cashier role runs the auto-print engine.
  enabled?: boolean;
}

export interface StuckPrintOrder {
  id: number;
  order_number?: number | string | null;
  table_number?: any;
  attempts: number;
  error: string;
}

// After this many consecutive failed print attempts, surface the order in a
// persistent banner so the cashier knows it's stuck retrying (e.g. printer is
// truly offline / out of paper) rather than silently looping forever.
const FAILURE_BANNER_THRESHOLD = 3;

export const useCashierPrinting = ({
  refreshDashboardData,
  enabled = true,
}: PrintingProps) => {
  const [qzStatus, setQzStatus] = useState<any>({
    connected: true,
    error: null,
  });

  // Per-order consecutive failure counts + the subset that crossed the
  // threshold (kept in state so the banner re-renders).
  const failureCountsRef = useRef<Map<number, number>>(new Map());
  const [stuckPrintOrders, setStuckPrintOrders] = useState<StuckPrintOrder[]>(
    [],
  );

  const errToString = useCallback((err: any) => {
    return typeof err === "string"
      ? err
      : err?.message
        ? String(err.message)
        : String(err || "Printer problem");
  }, []);

  const recordPrintFailure = useCallback(
    (order: any, err: any) => {
      const id = Number(order?.id);
      if (!Number.isFinite(id)) return;
      const attempts = (failureCountsRef.current.get(id) || 0) + 1;
      failureCountsRef.current.set(id, attempts);
      if (attempts < FAILURE_BANNER_THRESHOLD) return;
      const msg = errToString(err);
      setStuckPrintOrders((prev) => {
        const others = prev.filter((o) => o.id !== id);
        return [
          ...others,
          { id, order_number: order?.order_number, table_number: order?.table_number, attempts, error: msg },
        ];
      });
    },
    [errToString],
  );

  const recordPrintSuccess = useCallback((orderId: number) => {
    const id = Number(orderId);
    failureCountsRef.current.delete(id);
    setStuckPrintOrders((prev) =>
      prev.some((o) => o.id === id) ? prev.filter((o) => o.id !== id) : prev,
    );
  }, []);

  const printingRef = useRef(new Set());
  const pollIntervalRef = useRef<any>(null);
  const isPollingUnprintedRef = useRef(false);
  const qzPollDelayMsRef = useRef(2000);
  const lastQzPollErrorLogAtRef = useRef(0);

  const lastErrorToastAtRef = useRef(0);

  const maybeToastError = useCallback((err: any) => {
    const now = getApproximateServerNow();
    if (now - lastErrorToastAtRef.current < 30000) return;
    lastErrorToastAtRef.current = now;
    const msg =
      typeof err === "string"
        ? err
        : err?.message
          ? String(err.message)
          : String(err || "Printer problem");
    console.error("Tauri Thermal Printer Error Details:", err);
    toast.error("The receipt didn't print. Check the printer is on and has paper.", { duration: 2000 });
    setQzStatus({ connected: false, error: msg });
  }, []);

  const pollUnprintedOrders = useCallback(async () => {
    // Same-window re-entrancy guard. Cross-window de-duplication is intentionally
    // not done here: the auto-print engine runs in every cashier window so a
    // single open window always prints. (Two windows on one PC would print each
    // ticket twice — run one window per PC.) Within a window, three layers keep
    // printing at-most-once without losing tickets: `printingRef` (concurrent
    // duplicate), the durable printed-registry checked per order below
    // (sequential duplicate — stale list, clobbered is_printed, failed
    // markPrinted), and mark-after-print (ticket loss on printer failure).
    if (isPollingUnprintedRef.current) return;
    isPollingUnprintedRef.current = true;
    try {
      const resp = await api.orders.getUnprinted({ timeout: 30000 });
      const orders = resp?.data?.data?.orders ?? resp?.data?.orders ?? [];
      let printed = false;

      for (const order of orders) {
        if (printingRef.current.has(order.id)) continue;

        // At-most-once guard: the `orders` list is a snapshot taken before this
        // loop started, and each native print takes seconds — an order later in
        // the list can get printed in the meantime (e.g. the cash-payment flow
        // calls printOrderImmediately), or its is_printed flag can be clobbered
        // by a concurrent server upsert. The durable registry records every
        // physically-successful print on this station, so consult it right
        // before printing and heal the DB flag instead of reprinting.
        if (hasOrderBeenPrintedHere(order.id)) {
          try {
            await api.orders.markPrinted(order.id);
          } catch {
            // Heal retried on the next poll; never print because a flag
            // write failed.
          }
          continue;
        }

        printingRef.current.add(order.id);
        try {
          // console.log(`[Tauri Print] Attempting to print order #${order.id}`);

          // printOrderNative owns all copy/station fan-out internally (per-station
          // copies for routed departments, the global copies setting for plain
          // ones). Call it exactly once so copies are never multiplied here.
          // Each printer's ticket is remembered under this key, so if one
          // printer fails the next poll prints only what's missing.
          await (api.orders as any).printOrderNative(order.id, undefined, {
            jobKey: `order:${order.id}`,
          });
          acknowledgePrinted(order.id);

          // The ticket is physically out — record it durably FIRST, so even if
          // markPrinted below fails the next poll skips-and-heals instead of
          // printing a duplicate.
          recordOrderPrintedHere(order.id);

          // Mark printed only AFTER the ticket physically printed. If the
          // native print above throws, the order stays unprinted and the next
          // poll re-queues it — so a printer failure never loses a ticket.
          // A markPrinted failure is NOT a print failure (the ticket exists):
          // swallow it so it can't reach the failure counter and trigger a
          // manual-retry banner for an already-printed order; the registry
          // skip above heals the flag on the next poll.
          try {
            await api.orders.markPrinted(order.id);
          } catch (markErr) {
            console.warn(
              "[Tauri Print] markPrinted failed after successful print; will heal on next poll",
              order.id,
              markErr,
            );
          }

          setQzStatus({ connected: true, error: null });
          recordPrintSuccess(order.id);

          const tablePart = order.table_number
            ? ` (Table ${order.table_number})`
            : "";
          toast.success(`Order #${tablePart} printed`, {
            duration: 2000,
          });
          printed = true;
        } catch (err) {
          console.error(
            "[Tauri Print] Auto-print failed for order",
            order.id,
            err,
          );
          recordPrintFailure(order, err);
          maybeToastError(err);
        } finally {
          printingRef.current.delete(order.id);
        }
      }
      if (printed) {
        await refreshDashboardData();
      }

      qzPollDelayMsRef.current = 2000;
    } catch (err) {
      const now = getApproximateServerNow();
      if (now - lastQzPollErrorLogAtRef.current > 10000) {
        lastQzPollErrorLogAtRef.current = now;
        console.error("[Tauri Print] Polling error:", err);
      }
      qzPollDelayMsRef.current = Math.min(
        Math.max(qzPollDelayMsRef.current * 2, 4000),
        30000,
      );
    } finally {
      isPollingUnprintedRef.current = false;
    }
  }, [
    maybeToastError,
    refreshDashboardData,
    recordPrintFailure,
    recordPrintSuccess,
  ]);

  const isPollingCancellationsRef = useRef(false);

  const pollPendingCancellations = useCallback(async () => {
    if (isPollingCancellationsRef.current) return;
    isPollingCancellationsRef.current = true;
    try {
      const resp: any = await (
        api.orders as any
      ).getPendingCancellationPrints();
      const orders = resp?.data?.data?.orders ?? resp?.data?.orders ?? [];

      for (const order of orders) {
        const registryKey = `cancel:${order.id}`;
        if (printingRef.current.has(registryKey)) continue;
        if (hasOrderBeenPrintedHere(registryKey)) continue;

        printingRef.current.add(registryKey);
        try {
          await (api.orders as any).printCancelledOrderNative(order.id);
          recordOrderPrintedHere(registryKey);
          toast.success(`Cancelled order ticket printed`, {
            duration: 2000,
          });
        } catch (err) {
          console.error(
            "[Tauri Print] Cancellation-ticket print failed for order",
            order.id,
            err,
          );
          maybeToastError(err);
        } finally {
          printingRef.current.delete(registryKey);
        }
      }
    } catch (err) {
      const now = getApproximateServerNow();
      if (now - lastQzPollErrorLogAtRef.current > 10000) {
        lastQzPollErrorLogAtRef.current = now;
        console.error("[Tauri Print] Cancellation polling error:", err);
      }
    } finally {
      isPollingCancellationsRef.current = false;
    }
  }, [maybeToastError]);

  const isPollingItemAdditionsRef = useRef(false);

  const pollUnprintedItemAdditions = useCallback(async () => {
    // Sibling of pollUnprintedOrders, same at-most-once discipline: a
    // same-window re-entrancy guard, the durable printed-registry (namespaced
    // "addition:{id}" so it can't collide with an order id in the same
    // registry), and mark-after-print.
    if (isPollingItemAdditionsRef.current) return;
    isPollingItemAdditionsRef.current = true;
    try {
      const resp: any = await (api.orders as any).getUnprintedItemAdditions();
      const itemAdditions =
        resp?.data?.data?.itemAdditions ?? resp?.data?.itemAdditions ?? [];

      for (const addition of itemAdditions) {
        const registryKey = `addition:${addition.id}`;
        if (printingRef.current.has(registryKey)) continue;

        if (hasOrderBeenPrintedHere(registryKey)) {
          try {
            await api.orders.markItemAdditionPrinted(addition.id);
          } catch {
            // Heal retried on the next poll.
          }
          continue;
        }

        printingRef.current.add(registryKey);
        try {
          await (api.orders as any).printAddedItemsNative(
            addition.order_id,
            addition.items,
            undefined,
            { jobKey: registryKey },
          );

          // Ticket physically out — record durably before the flag write, same
          // ordering as order tickets.
          recordOrderPrintedHere(registryKey);

          try {
            await api.orders.markItemAdditionPrinted(addition.id);
          } catch (markErr) {
            console.warn(
              "[Tauri Print] markItemAdditionPrinted failed after successful print; will heal on next poll",
              addition.id,
              markErr,
            );
          }

          setQzStatus({ connected: true, error: null });
          toast.success(`Added items printed`, { duration: 2000 });
        } catch (err) {
          console.error(
            "[Tauri Print] Auto-print failed for item addition",
            addition.id,
            err,
          );
          maybeToastError(err);
        } finally {
          printingRef.current.delete(registryKey);
        }
      }
    } catch (err) {
      const now = getApproximateServerNow();
      if (now - lastQzPollErrorLogAtRef.current > 10000) {
        lastQzPollErrorLogAtRef.current = now;
        console.error("[Tauri Print] Item-addition polling error:", err);
      }
    } finally {
      isPollingItemAdditionsRef.current = false;
    }
  }, [maybeToastError]);

  const printOrderImmediately = useCallback(
    async (orderId: number, opts?: { force?: boolean }) => {
      if (printingRef.current.has(orderId)) return;

      // At-most-once guard for automatic callers (e.g. the cash-payment flow
      // fires this unconditionally): if this station already physically
      // printed the order — typically the background engine beat us to it —
      // do NOT print it again. Only an explicit manual reprint (force) may.
      if (!opts?.force && hasOrderBeenPrintedHere(orderId)) {
        try {
          await api.orders.markPrinted(orderId);
        } catch {
          // Flag heal only; the next poll retries it.
        }
        return;
      }

      printingRef.current.add(orderId);
      try {
        // printOrderNative owns all copy/station fan-out internally; call it
        // once so copies are never multiplied at this layer. An order this
        // station already fully printed is a deliberate reprint (all tickets);
        // anything else — e.g. retrying a stuck order — prints only the
        // tickets that haven't come out yet.
        const fullyPrinted = hasOrderBeenPrintedHere(orderId);
        await (api.orders as any).printOrderNative(orderId, undefined, {
          jobKey: fullyPrinted ? undefined : `order:${orderId}`,
        });
        if (!fullyPrinted) acknowledgePrinted(orderId);

        // Ticket is physically out — record durably before the flag write so
        // a markPrinted failure can never lead to an automatic duplicate.
        recordOrderPrintedHere(orderId);

        // Mark printed only AFTER the ticket physically printed, so a printer
        // failure leaves the order queued for the background poll to retry.
        // As in the poll loop, a markPrinted failure is not a print failure.
        try {
          await api.orders.markPrinted(orderId);
        } catch (markErr) {
          console.warn(
            "[Immediate Tauri Print] markPrinted failed after successful print; will heal on next poll",
            orderId,
            markErr,
          );
        }

        setQzStatus({ connected: true, error: null });
        recordPrintSuccess(orderId);
        toast.success(`Order printed`, { duration: 1000 });
      } catch (err: any) {
        console.error(
          `[Immediate Tauri Print] Print failed for order #${orderId}:`,
          err,
        );
        recordPrintFailure({ id: orderId }, err);
        maybeToastError(err);
      } finally {
        printingRef.current.delete(orderId);
      }
    },
    [maybeToastError, recordPrintFailure, recordPrintSuccess],
  );

  // Background Polling Effect
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const tick = async () => {
      if (cancelled) return;
      try {
        await pollUnprintedOrders();
        if (cancelled) return;
        await pollUnprintedItemAdditions();
        if (cancelled) return;
        await pollPendingCancellations();
      } finally {
        if (cancelled) return;
        const delay = qzPollDelayMsRef.current;
        pollIntervalRef.current = setTimeout(tick, delay);
      }
    };

    tick();

    return () => {
      cancelled = true;
      if (pollIntervalRef.current) clearTimeout(pollIntervalRef.current);
    };
  }, [
    pollUnprintedOrders,
    pollUnprintedItemAdditions,
    pollPendingCancellations,
    enabled,
  ]);

  // Real-time order stream (WebSocket). While online, the device keeps an
  // active branch-scoped socket to the backend; an order created by a waiter
  // arrives instantly and triggers an immediate refresh + auto-print pass.
  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = orderSocket.subscribeNewOrder(async (order) => {
      try {
        // The socket payload carries the full order. The cashier list reads
        // from the local DB, so persist it locally before refreshing —
        // otherwise the refresh re-reads a local table that has no record of
        // the order (e.g. one created on the web waiter app) and shows nothing.
        if (order) {
          await persistServerOrders([order]);
        }
        if (order?.source === "qr") {
          playChime();
          // The table's assigned waiter (QR orders are attributed to them).
          const msg = t("New QR order #{n} · Table {table}", { n: order.order_number ?? "", table: order.table_number ?? "?" });
          const waiter = order?.employee_name ? ` · ${order.employee_name}` : ` · ${t("no waiter")}`;
          toast(`${msg}${waiter}`, {
            duration: 5000,
          });
        }
        refreshDashboardData();
        await pollUnprintedOrders();
      } catch (e) {
        // ignore
      }
    });

    return () => {
      unsubscribe();
    };
  }, [pollUnprintedOrders, refreshDashboardData, enabled]);

  // Real-time order updates (WebSocket). When a web cashier confirms or settles
  // an order's payment, the backend pushes the updated order here. The cashier
  // list reads from the local DB, so persist the new paid/partially-paid state
  // before refreshing — otherwise the refresh re-reads a stale local row and the
  // order keeps showing as unpaid until the next pull. A cancellation arrives
  // the same way, so this is also the instant path for the void-ticket print —
  // without it, a cancellation would still print, just up to one poll tick late.
  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = orderSocket.subscribeOrderUpdated(async (order) => {
      try {
        if (order) {
          await persistServerOrders([order]);
        }
        refreshDashboardData();
        await pollPendingCancellations();
      } catch (e) {
        // ignore
      }
    });

    return () => {
      unsubscribe();
    };
  }, [refreshDashboardData, pollPendingCancellations, enabled]);

  // Real-time item-addition stream (WebSocket). A waiter/cashier added items to
  // an already-open order — persist the addition locally then print it
  // instantly instead of waiting for the next poll tick.
  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = orderSocket.subscribeItemsAdded(async (payload) => {
      try {
        if (payload?.order) {
          await persistServerOrders([payload.order]);
        }
        if (payload?.addition) {
          await persistServerItemAddition(payload.addition);
        }
        refreshDashboardData();
        await pollUnprintedItemAdditions();
      } catch (e) {
        // ignore
      }
    });

    return () => {
      unsubscribe();
    };
  }, [pollUnprintedItemAdditions, refreshDashboardData, enabled]);

  // Owner pressed "Print a test QR ticket" for a section in the web settings:
  // print a test page on that section's printer (or the main printer if the
  // section has none), so routing can be checked without a real order.
  useEffect(() => {
    if (!enabled) return;
    return orderSocket.subscribeQrEvents(async (event) => {
      if (event.type !== "qr_test_ticket") return;
      const section = String(event.payload?.section || "").trim();
      if (!section) return;
      const printer =
        getDepartmentStations(section).find((s) => s.printer)?.printer ||
        getPrinterForDepartment(section) ||
        getActivePrinterName();
      try {
        await (api.orders as any).testPrintNative(printer);
        toast.success(`Test QR ticket printed for ${section}`, { duration: 3000 });
      } catch {
        toast.error(`The test ticket for ${section} didn't print. Check that printer.`, { duration: 4000 });
      }
    });
  }, [enabled]);

  // Diagnostic Printer testing utility
  const testQzPrint = async () => {
    try {
      toast.loading("Printing a test page…", {
        id: "tauri-test",
      });
      await (api.orders as any).testPrintNative(getActivePrinterName());
      toast.success(
        t("Test page sent to {printer}", { printer: getActivePrinterName() || t("the main printer") }),
        { id: "tauri-test" },
      );
      setQzStatus({ connected: true, error: null });
    } catch (err: any) {
      console.error("[Tauri Print Test] Error:", err);
      toast.error("The test page didn't print. Check the printer is on and has paper.", {
        id: "tauri-test",
        duration: 2000,
      });
      setQzStatus({ connected: false, error: err.message || String(err) });
    }
  };

  return {
    qzStatus,
    testQzPrint,
    printOrderImmediately,
    pollUnprintedOrders,
    stuckPrintOrders,
    // Manual "retry now" — an explicit human action, so it bypasses the
    // printed-registry guard (a stuck order never printed, so the guard
    // wouldn't normally block it; force also covers a deliberate reprint).
    retryStuckPrint: (orderId: number) =>
      printOrderImmediately(orderId, { force: true }),
  };
};
