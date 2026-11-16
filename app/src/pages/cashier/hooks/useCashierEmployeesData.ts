import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import api from "@/application";
import { useAuth } from "@/context/AuthContext";
import { getApproximateServerDate } from "@/shared/utils/serverTime";
import { formatETB } from '@/lib/format';
import { friendlyError } from '@/lib/errors';

// Resolve a stats range key into concrete [from, to] Date bounds. Returns null
// for "all" (no window). Shared by the stats calculation and by the backend
// fetch so we only ever pull the orders the selected range actually needs
// instead of the waiter's entire history.
const computeRangeBounds = (
  range: string,
  now: Date,
): { from: Date; to: Date } | null => {
  if (range === "today") {
    return {
      from: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0),
      to: new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        23,
        59,
        59,
        999,
      ),
    };
  }
  if (range === "yesterday") {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return {
      from: new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0),
      to: new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999),
    };
  }
  if (range === "week") {
    const from = new Date(now);
    from.setDate(from.getDate() - 6);
    from.setHours(0, 0, 0, 0);
    return { from, to: new Date(now) };
  }
  if (range === "month") {
    const from = new Date(now);
    from.setDate(from.getDate() - 29);
    from.setHours(0, 0, 0, 0);
    return { from, to: new Date(now) };
  }
  return null; // "all" — no window
};

// How often (in auto-refresh ticks) to run the heavier stats fetch. The cheap
// pending-queue re-read runs every tick; the full range fetch runs every Nth.
const FULL_REFRESH_EVERY_TICKS = 6;
const AUTO_REFRESH_MS = 5000;

/** Drop guests' own (QR) orders: they belong on the Customer orders page. */
const withoutCustomerOrders = (list: unknown): any[] =>
  (Array.isArray(list) ? list : []).filter((o: any) => o?.source !== "qr");

export const useCashierEmployeesData = () => {
  const { user } = useAuth() as any;
  const [loading, setLoading] = useState(true);

  const [employees, setEmployees] = useState<any[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  // Exact-match table selection (not a substring search) — driven by clicking
  // a "Table N" pill rather than typing. Empty string = no table selected.
  const [selectedTable, setSelectedTable] = useState("");

  const [statsRange, setStatsRange] = useState("today");
  const [employeeOrders, setEmployeeOrders] = useState<any[]>([]);
  const [employeeStats, setEmployeeStats] = useState({
    ordersCreated: 0,
    ordersServed: 0,
    totalRevenue: 0,
    pendingBalance: 0,
  });

  const [ordersForPayment, setOrdersForPayment] = useState<any[]>([]);
  const [orderDetailsById, setOrderDetailsById] = useState<{
    [key: string]: any;
  }>({});
  const [loadingOrderIds, setLoadingOrderIds] = useState<Set<string>>(
    () => new Set(),
  );
  const fetchedOrderIdsRef = useRef<Set<string>>(new Set());
  const [processingOrders, setProcessingOrders] = useState<Set<string>>(
    new Set(),
  );

  // Mirrors of state read inside the auto-refresh interval, kept in refs so the
  // interval can consult the latest values without resubscribing every render.
  const statsRangeRef = useRef("today");
  const settlingAllRef = useRef(false);
  const processingOrdersRef = useRef<Set<string>>(processingOrders);

  const [showProcessPaymentConfirmModal, setShowProcessPaymentConfirmModal] =
    useState(false);
  const [confirmProcessPaymentOrder, setConfirmProcessPaymentOrder] =
    useState<any>(null);

  // Selected payment method for the shared ConfirmCashPaymentModal.
  const [paymentMethod, setPaymentMethod] = useState("cash");

  // Settle-all (batch) state.
  const [showSettleAllModal, setShowSettleAllModal] = useState(false);
  const [settlingAll, setSettlingAll] = useState(false);
  const [settleAllProgress, setSettleAllProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const normalizeStatus = useCallback(
    (s: any) =>
      String(s || "")
        .toLowerCase()
        .replace(/[^a-z]/g, "")
        .trim(),
    [],
  );

  const selectedEmployee = useMemo(() => {
    const id = selectedEmployeeId ? selectedEmployeeId : null;
    if (id === null || id === "") return null;
    return employees.find((e) => e.id === id) || null;
  }, [employees, selectedEmployeeId]);

  const ordersForPaymentSorted = useMemo(() => {
    const list = Array.isArray(ordersForPayment) ? ordersForPayment : [];
    const filteredByTable = list.filter((o) => {
      if (!selectedTable) return true;
      return String(o?.table_number ?? "").trim() === selectedTable;
    });

    return filteredByTable.slice().sort((a, b) => {
      const ad = new Date(a?.created_at || a?.updated_at);
      const bd = new Date(b?.created_at || b?.updated_at);
      const at = Number.isNaN(ad.getTime()) ? null : ad.getTime();
      const bt = Number.isNaN(bd.getTime()) ? null : bd.getTime();
      if (at !== null && bt !== null) return bt - at;
      if (at !== null) return -1;
      if (bt !== null) return 1;
      const aid = a?.id != null ? a.id : 0;
      const bid = b?.id != null ? b.id : 0;
      return bid - aid;
    });
  }, [ordersForPayment, selectedTable]);

  // Distinct table numbers in the (unfiltered) queue, each with order count +
  // total, for the table-selector pill row.
  const tableSummaries = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    for (const o of Array.isArray(ordersForPayment) ? ordersForPayment : []) {
      const t = o?.table_number != null ? String(o.table_number).trim() : "";
      if (!t) continue;
      const entry = map.get(t) ?? { count: 0, total: 0 };
      entry.count += 1;
      entry.total += parseFloat(o.total_amount) || 0;
      map.set(t, entry);
    }
    return Array.from(map.entries())
      .sort((a, b) => {
        const an = parseFloat(a[0]);
        const bn = parseFloat(b[0]);
        if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
        return a[0].localeCompare(b[0]);
      })
      .map(([table_number, v]) => ({ table_number, ...v }));
  }, [ordersForPayment]);

  // Drop a stale table filter once that table has no orders left for this
  // employee (e.g. all settled, or the employee selection changed).
  useEffect(() => {
    if (!selectedTable) return;
    const stillExists = (Array.isArray(ordersForPayment) ? ordersForPayment : []).some(
      (o) => String(o?.table_number ?? "").trim() === selectedTable,
    );
    if (!stillExists) setSelectedTable("");
  }, [ordersForPayment, selectedTable]);

  const fetchEmployees = async () => {
    const res = await api.users.getWaiters();
    const list =
      (res as any)?.data?.data?.users ??
      (res as any)?.data?.users ??
      (res as any)?.data?.waiters ??
      [];
    const arr = Array.isArray(list) ? list : [];
    const normalized = arr.map((u: any) => ({
      id: u.id,
      username: u.username,
      full_name: u.full_name || u.name || u.username,
      role: u.role,
      is_active: u.is_active !== false,
    }));
    setEmployees(normalized);
  };

  // Guests' own (QR) orders are attributed to their table's waiter, but they
  // live on the separate Customer orders page — never mixed into a waiter's
  // orders, payments or totals here.
  // Cheap refresh: re-read only the local pending-payment queue. The local DB
  // is kept current by the background orders_pull sync task + realtime socket,
  // so this needs no backend round-trip and no full-history re-persist.
  const refreshOrdersForPayment = useCallback(async (employeeId: string) => {
    const resp = await api.orders.getOrdersForPayment({
      employee_id: employeeId,
    });
    const raw =
      (resp as any)?.data?.data?.orders ?? (resp as any)?.data?.orders ?? [];
    setOrdersForPayment(withoutCustomerOrders(raw));
  }, []);

  const fetchEmployeeData = useCallback(async (employeeId: string) => {
    // Scope the (heavier) history fetch to the currently selected range so we
    // never pull the waiter's entire order history just to show "today".
    const bounds = computeRangeBounds(
      statsRangeRef.current,
      getApproximateServerDate(),
    );
    // Organization orders settle on that organization's own credit ledger, not
    // as cash the employee collected — never count them toward this
    // employee's paid/unpaid totals.
    const allOrdersParams: any = {
      type: "cafe",
      employee_id: employeeId,
      exclude_organization: "1",
    };
    if (bounds) {
      allOrdersParams.date_from = bounds.from.toISOString();
      allOrdersParams.date_to = bounds.to.toISOString();
    }

    const [ordersForPaymentResp, allOrdersResp] = await Promise.allSettled([
      api.orders.getOrdersForPayment({ employee_id: employeeId }),
      api.orders.getAll(allOrdersParams),
    ]);

    const ordersForPaymentRaw =
      ordersForPaymentResp?.status === "fulfilled"
        ? ((ordersForPaymentResp.value as any)?.data?.data?.orders ??
          (ordersForPaymentResp.value as any)?.data?.orders ??
          [])
        : [];
    setOrdersForPayment(withoutCustomerOrders(ordersForPaymentRaw));

    const allOrdersRaw =
      allOrdersResp?.status === "fulfilled"
        ? ((allOrdersResp.value as any)?.data?.data?.orders ??
          (allOrdersResp.value as any)?.data?.orders ??
          (allOrdersResp.value as any)?.data?.data ??
          [])
        : [];
    setEmployeeOrders(withoutCustomerOrders(allOrdersRaw));
  }, []);

  // Keep interval-facing refs current without forcing the interval to resubscribe.
  useEffect(() => {
    statsRangeRef.current = statsRange;
  }, [statsRange]);
  useEffect(() => {
    settlingAllRef.current = settlingAll;
  }, [settlingAll]);
  useEffect(() => {
    processingOrdersRef.current = processingOrders;
  }, [processingOrders]);

  const getOrderItemsForRow = useCallback(
    (order: any) => {
      if (!order) return [];
      const id = order?.id != null ? order.id : null;
      const fromCache =
        id !== null && id !== null && id !== undefined && id !== ""
          ? orderDetailsById?.[id]?.items
          : null;
      const items = fromCache ?? order?.items;
      return Array.isArray(items) ? items : [];
    },
    [orderDetailsById],
  );

  // Load missing order details
  useEffect(() => {
    const list = Array.isArray(ordersForPayment) ? ordersForPayment : [];
    const missing = list
      .map((o) => (o?.id != null ? o.id : null))
      .filter((id): id is string => id !== null && id !== "")
      .filter((id) => {
        if (fetchedOrderIdsRef.current.has(id)) return false;
        if (loadingOrderIds.has(id)) return false;
        const existing = orderDetailsById?.[id];
        if (
          existing &&
          Array.isArray(existing.items) &&
          existing.items.length > 0
        )
          return false;
        const order = list.find((x) => x?.id === id);
        const items = Array.isArray(order?.items) ? order.items : [];
        return items.length === 0;
      });

    if (missing.length === 0) return;

    missing.forEach((id) => {
      setLoadingOrderIds((prev) => {
        const next = new Set(prev || []);
        next.add(id);
        return next;
      });

      api.orders
        .getById(id)
        .then((resp) => {
          const order =
            (resp as any)?.data?.data?.order ?? (resp as any)?.data?.order;
          if (order?.id == null) return;
          const oid = order.id;
          if (oid === "") return;
          setOrderDetailsById((prev) => ({ ...(prev || {}), [oid]: order }));
          fetchedOrderIdsRef.current.add(oid);
        })
        .catch(() => {
          fetchedOrderIdsRef.current.add(id);
        })
        .finally(() => {
          setLoadingOrderIds((prev) => {
            const next = new Set(prev || []);
            next.delete(id);
            return next;
          });
        });
    });
  }, [ordersForPayment, loadingOrderIds, orderDetailsById]);

  // Initial load
  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        await fetchEmployees();
      } catch (e) {
        console.error("Cashier employees load error:", e);
        toast.error("Couldn't load waiters. Please try again.");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  // Handle employee view switch
  useEffect(() => {
    const loadEmployeeView = async () => {
      const id = selectedEmployeeId ? selectedEmployeeId : null;
      if (id === null || id === "") {
        setOrdersForPayment([]);
        setEmployeeOrders([]);
        return;
      }

      try {
        setLoading(true);
        await fetchEmployeeData(id);
      } catch (e) {
        console.error("Cashier employee data error:", e);
        toast.error("Couldn't load this waiter's payments. Please try again.");
      } finally {
        setLoading(false);
      }
    };
    loadEmployeeView();
  }, [selectedEmployeeId, fetchEmployeeData]);

  // Calculate employee stats dynamically
  useEffect(() => {
    const orders = Array.isArray(employeeOrders) ? employeeOrders : [];

    const now = getApproximateServerDate();
    const bounds = computeRangeBounds(statsRange, now);
    const from: Date | null = bounds?.from ?? null;
    const to: Date | null = bounds?.to ?? null;

    const rangeOrders =
      from && to
        ? orders.filter((o) => {
            const d = new Date(o.created_at);
            if (Number.isNaN(d.getTime())) return false;
            return d >= from! && d <= to!;
          })
        : orders;

    const served = rangeOrders.filter((o) => {
      const st = normalizeStatus(o.status);
      const pst = normalizeStatus(o.payment_status);
      return ["completed", "paid", "done"].includes(st) || pst === "paid";
    });
    const revenue = served.reduce(
      (sum, o) => sum + (parseFloat(o.total_amount) || 0),
      0,
    );

    const pendingBalance = rangeOrders
      .filter((o) => {
        const st = normalizeStatus(o.status);
        const pst = normalizeStatus(o.payment_status);
        const isCanceled =
          st === "deleted" || st === "cancelled" || st === "canceled";
        const isPaid =
          pst === "paid" || st === "paid" || st === "completed" || st === "done";
        return !isCanceled && !isPaid;
      })
      .reduce((sum, o) => sum + (parseFloat(o.total_amount) || 0), 0);

    setEmployeeStats({
      ordersCreated: rangeOrders.length,
      ordersServed: served.length,
      totalRevenue: revenue,
      pendingBalance,
    });
  }, [statsRange, employeeOrders, normalizeStatus]);

  // Refetch the range-scoped history when the selected range changes. Runs only
  // on an actual range change (not on employee switch — that path is handled by
  // the loadEmployeeView effect, and id is empty on first mount).
  useEffect(() => {
    const id = selectedEmployeeId ? selectedEmployeeId : null;
    if (id === null || id === "") return;
    fetchEmployeeData(id).catch((err) => {
      console.error("Range refetch error:", err);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statsRange]);

  // Auto-refresh. Every tick does the cheap local pending-queue re-read; the
  // heavier range-scoped stats fetch runs only every Nth tick. Both are skipped
  // while a payment or bulk-settle is in flight so the refresh never competes
  // with the settle for the DB/network.
  useEffect(() => {
    const id = selectedEmployeeId ? selectedEmployeeId : null;
    if (id === null || id === "") return;

    let tick = 0;
    const refreshInterval = setInterval(() => {
      if (settlingAllRef.current || processingOrdersRef.current.size > 0) return;
      tick += 1;
      refreshOrdersForPayment(id).catch((err) => {
        console.error("Auto-refresh error:", err);
      });
      if (tick % FULL_REFRESH_EVERY_TICKS === 0) {
        fetchEmployeeData(id).catch((err) => {
          console.error("Auto-refresh (full) error:", err);
        });
      }
    }, AUTO_REFRESH_MS);

    return () => clearInterval(refreshInterval);
  }, [selectedEmployeeId, refreshOrdersForPayment, fetchEmployeeData]);

  const openProcessPaymentConfirm = (order: any) => {
    if (!order) return;
    if (processingOrders.has(order.id)) return;
    setConfirmProcessPaymentOrder(order);
    setShowProcessPaymentConfirmModal(true);
  };

  const handleProcessPaymentNo = () => {
    setShowProcessPaymentConfirmModal(false);
    setConfirmProcessPaymentOrder(null);
  };

  const handleProcessPayment = useCallback(
    async (order: any, methodOverride?: string) => {
      if (processingOrders.has(order.id)) return;

      const method = methodOverride || paymentMethod || "cash";

      try {
        setProcessingOrders((prev) => {
          const next = new Set(prev);
          next.add(order.id);
          return next;
        });

        setOrdersForPayment((prev) => prev.filter((o) => o.id !== order.id));

        const paymentData = {
          order_id: order.id,
          amount: order.total_amount,
          payment_method: method,
          status: method === "cash" ? "paid" : "pending",
          processed_by: user.id,
        };

        const createResp = await api.payments.create(paymentData);
        const createdPayment = (createResp as any)?.data?.data?.payment;
        if (createdPayment?.id) {
          await api.payments.confirm(createdPayment.id, {
            processed_by: user.id,
          });
        }

        toast.success("Payment saved");
        if (selectedEmployeeId) {
          await fetchEmployeeData(selectedEmployeeId);
        }
      } catch (e: any) {
        console.error("Create payment error:", e);
        if (
          e.response?.status === 400 &&
          e.response?.data?.message?.includes("already exists")
        ) {
          toast.error("This order is already paid.");
          if (selectedEmployeeId) {
            await fetchEmployeeData(selectedEmployeeId);
          }
        } else {
          toast.error(friendlyError(e, "Couldn't save the payment. Please try again."));
          if (selectedEmployeeId) {
            await fetchEmployeeData(selectedEmployeeId);
          }
        }
      } finally {
        setProcessingOrders((prev) => {
          const next = new Set(prev);
          next.delete(order.id);
          return next;
        });
      }
    },
    [
      user.id,
      selectedEmployeeId,
      fetchEmployeeData,
      processingOrders,
      paymentMethod,
    ],
  );

  const handleProcessPaymentYes = async () => {
    const order = confirmProcessPaymentOrder;
    if (!order) return;

    setShowProcessPaymentConfirmModal(false);
    setConfirmProcessPaymentOrder(null);
    await handleProcessPayment(order, paymentMethod);
  };

  // Combined amount of every invoice currently waiting for payment.
  const pendingSettleTotal = useMemo(
    () =>
      ordersForPaymentSorted.reduce(
        (sum, o) => sum + (parseFloat(o.total_amount) || 0),
        0,
      ),
    [ordersForPaymentSorted],
  );

  const openSettleAllConfirm = () => {
    if (ordersForPaymentSorted.length === 0 || settlingAll) return;
    setShowSettleAllModal(true);
  };

  const handleSettleAllNo = () => {
    if (settlingAll) return;
    setShowSettleAllModal(false);
  };

  // Confirm every pending invoice for the selected waiter, one after another.
  const handleSettleAll = useCallback(async () => {
    if (settlingAll) return;
    // Snapshot so the list can shrink underneath us as each one clears.
    const orders = ordersForPaymentSorted.filter(
      (o) => !processingOrders.has(o.id),
    );
    if (orders.length === 0) return;

    const method = paymentMethod || "cash";
    setSettlingAll(true);
    setSettleAllProgress({ done: 0, total: orders.length });
    let ok = 0;
    let fail = 0;

    // Sequential — avoids hammering the backend and racing the auto-refresh.
    for (let i = 0; i < orders.length; i++) {
      const order = orders[i];
      try {
        setOrdersForPayment((prev) => prev.filter((o) => o.id !== order.id));

        const createResp = await api.payments.create({
          order_id: order.id,
          amount: order.total_amount,
          payment_method: method,
          status: method === "cash" ? "paid" : "pending",
          processed_by: user.id,
        });
        const createdPayment = (createResp as any)?.data?.data?.payment;
        if (createdPayment?.id) {
          await api.payments.confirm(createdPayment.id, {
            processed_by: user.id,
          });
        }
        ok += 1;
      } catch (e: any) {
        // A pre-existing payment isn't a real failure for a bulk settle.
        if (
          e?.response?.status === 400 &&
          e?.response?.data?.message?.includes("already exists")
        ) {
          ok += 1;
        } else {
          console.error("Settle-all error:", e);
          fail += 1;
        }
      } finally {
        setSettleAllProgress({ done: i + 1, total: orders.length });
      }
    }

    setSettlingAll(false);
    setShowSettleAllModal(false);
    setSettleAllProgress(null);

    if (fail === 0) toast.success(`Paid ${ok} order${ok === 1 ? "" : "s"}`);
    else if (ok === 0)
      toast.error(`Couldn't take payment for ${fail} order${fail === 1 ? "" : "s"}. Please try again.`);
    else toast(`Paid ${ok}. ${fail} didn't go through. Please try again.`);

    if (selectedEmployeeId) {
      await fetchEmployeeData(selectedEmployeeId).catch(() => {});
    }
  }, [
    settlingAll,
    ordersForPaymentSorted,
    processingOrders,
    paymentMethod,
    user.id,
    selectedEmployeeId,
    fetchEmployeeData,
  ]);

  const formatOrderItemsPreview = useCallback((items: any[]) => {
    const arr = Array.isArray(items) ? items : [];
    if (arr.length === 0) return "";
    const parts = arr
      .slice(0, 3)
      .map((it) => {
        const qty = parseInt(it.quantity, 10);
        const name = it.menu_item_name || it.name || "";
        if (!name) return null;
        return `${Number.isFinite(qty) ? qty : 1}x ${name}`;
      })
      .filter(Boolean);
    if (parts.length === 0) return "";
    const remaining = arr.length - 3;
    return remaining > 0
      ? `${parts.join(", ")} +${remaining} more`
      : parts.join(", ");
  }, []);

  const formatCurrency = formatETB;

  return {
    loading,
    employees,
    selectedEmployeeId,
    setSelectedEmployeeId,
    selectedTable,
    setSelectedTable,
    tableSummaries,
    statsRange,
    setStatsRange,
    employeeOrders,
    employeeStats,
    ordersForPaymentSorted,
    orderDetailsById,
    loadingOrderIds,
    processingOrders,
    showProcessPaymentConfirmModal,
    confirmProcessPaymentOrder,
    selectedEmployee,
    paymentMethod,
    setPaymentMethod,
    normalizeStatus,
    getOrderItemsForRow,
    openProcessPaymentConfirm,
    handleProcessPaymentNo,
    handleProcessPaymentYes,
    handleProcessPayment,
    pendingSettleTotal,
    showSettleAllModal,
    settlingAll,
    settleAllProgress,
    openSettleAllConfirm,
    handleSettleAllNo,
    handleSettleAll,
    formatOrderItemsPreview,
    formatCurrency,
  };
};
