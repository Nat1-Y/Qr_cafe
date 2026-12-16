import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { flushSync } from "react-dom";
import api from "@/application";
import { isOnline } from "@/infrastructure/api/http-client";
import { syncEngine } from "@/infrastructure/sync/sync-engine";
import { staffLoadedSince } from "@/infrastructure/adapters/users.adapter";
import { useSyncRefetch } from "@/hooks/useSyncRefetch";
import { t } from "@/i18n";
import toast from "@/i18n/toast";
import { friendlyError } from '@/lib/errors';
import { isGuestOnlinePayment } from '@/lib/payments';

interface DataProps {
  user: any;
  printOrderImmediately: (orderId: number) => Promise<void>;
  pollUnprintedOrders: () => Promise<void>;
}

export const useCashierData = ({ user }: DataProps) => {
  const resolveOrderId = useCallback((entry: any) => {
    const directOrderId = entry?.order_id != null ? entry.order_id : null;
    if (directOrderId != null && directOrderId !== "") return directOrderId;

    const nestedOrderId = entry?.order?.id != null ? entry.order.id : null;
    if (nestedOrderId != null && nestedOrderId !== "") return nestedOrderId;

    const metaOrderId =
      entry?.meta?.orderId != null ? entry.meta.orderId : null;
    if (metaOrderId != null && metaOrderId !== "") return metaOrderId;

    const metaOrderIdAlt =
      entry?.meta?.order_id != null ? entry.meta.order_id : null;
    if (metaOrderIdAlt != null && metaOrderIdAlt !== "") return metaOrderIdAlt;

    const orderLocalId =
      entry?.orderLocalId != null
        ? entry.orderLocalId
        : (entry?.order_local_id ?? null);
    if (orderLocalId != null && String(orderLocalId).trim() !== "") {
      const parsed = String(orderLocalId);
      if (Number.isFinite(parsed)) return parsed;
    }

    const directId = entry?.id != null ? entry.id : null;
    if (directId != null && directId !== "") return directId;

    return null;
  }, []);

  // ── Dashboard data ──────────────────────────────────────────────────────────
  const [loading, setLoading] = useState(true);
  const [orderDetailsById, setOrderDetailsById] = useState<any>({});
  const [orderIndex, setOrderIndex] = useState<any>({
    byId: {},
    byRemoteId: {},
    byLocalId: {},
  });
  const [menuMainCategoryById, setMenuMainCategoryById] = useState<any>({});
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [expandedRecentPaymentIds, setExpandedRecentPaymentIds] = useState<any>(
    () => new Set(),
  );
  const [loadingRecentPaymentOrderIds, setLoadingRecentPaymentOrderIds] =
    useState<any>(() => new Set());
  const [processingOrders, setProcessingOrders] = useState<any>(new Set());
  const processingOrdersRef = useRef<any>(new Set());

  const [dashboardData, setDashboardData] = useState<any>({
    pendingPayments: [],
    recentPayments: [],
    ordersForPayment: [],
    paymentsAll: [],
  });

  const [syncStatus, setSyncStatus] = useState({
    online: true,
    syncing: false,
    unsyncedCount: 0,
  });

  useEffect(() => {
    const unsubscribe = syncEngine.subscribe((status) => {
      setSyncStatus(status);
    });
    return () => unsubscribe();
  }, []);

  const refreshDashboardData = useCallback(
    async (opts?: { localOnly?: boolean }) => {
      const localOnly = opts?.localOnly === true;
      try {
        const [pendingResult, paymentsResult, ordersForPaymentResult] =
          (await Promise.allSettled([
            api.payments.getPending(),
            // Only the payments history reconcile hits the network; orders/pending
            // already read from local SQLite. localOnly keeps the whole refresh
            // off the wire so it stays instant.
            api.payments.getAll(undefined, { localOnly }),
            api.orders.getOrdersForPayment(),
          ])) as any[];

        setDashboardData((prev: any) => {
          const pendingPaymentsRaw =
            pendingResult?.status === "fulfilled"
              ? (pendingResult.value?.data?.data?.payments ??
                pendingResult.value?.data?.payments ??
                [])
              : prev.pendingPayments;

          const paymentsAllRaw =
            paymentsResult?.status === "fulfilled"
              ? (paymentsResult.value?.data?.data?.payments ??
                paymentsResult.value?.data?.payments ??
                [])
              : prev.paymentsAll;

          const ordersForPaymentRaw =
            ordersForPaymentResult?.status === "fulfilled"
              ? (ordersForPaymentResult.value?.data?.data?.orders ??
                ordersForPaymentResult.value?.data?.orders ??
                [])
              : prev.ordersForPayment;

          // Guests who paid by phone are not cashier money: keep them out of
          // "Money in", recent payments and the payment report.
          const paymentsAll = Array.isArray(paymentsAllRaw)
            ? paymentsAllRaw.filter((p: any) => !isGuestOnlinePayment(p))
            : [];

          return {
            ...prev,
            pendingPayments: Array.isArray(pendingPaymentsRaw)
              ? pendingPaymentsRaw
              : [],
            recentPayments: paymentsAll.slice(0, 10),
            ordersForPayment: Array.isArray(ordersForPaymentRaw)
              ? ordersForPaymentRaw
              : [],
            paymentsAll,
          };
        });
      } catch (err) {
        // Silently ignore
      }
    },
    [],
  );

  const [manualSyncing, setManualSyncing] = useState(false);

  const handleManualSync = async () => {
    if (manualSyncing) return;
    if (!syncStatus.online) {
      toast.error(
        "No internet. Your work is saved and will send later.",
      );
      return;
    }
    setManualSyncing(true);
    toast.loading("Syncing…", { id: "manual-sync-progress" });
    let success = false;
    let notSent = 0;
    try {
      await syncEngine.waitUntilIdle();
      const startedAt = Date.now();
      // sync() is true once every step has run, even if the server couldn't be
      // reached, so also check that the staff list really came in.
      success = (await syncEngine.sync()) && staffLoadedSince(startedAt);
      notSent = await syncEngine.getUnsyncedCount();
    } catch (error) {
      console.error("[sync] Manual sync failed", error);
    } finally {
      toast.dismiss("manual-sync-progress");
      setManualSyncing(false);
    }
    refreshDashboardData();
    if (success && notSent === 0) {
      toast.success("Synced. Everything is up to date.");
    } else if (success) {
      toast(t("Synced, but {n} not sent yet. The till will keep trying.", { n: notSent }));
    } else {
      toast.error("Sync didn't finish. Your work is saved. Please try again.");
    }
  };

  const confirmPaymentOnly = async (paymentId: any) => {
    const resp = await api.payments.confirm(paymentId, {
      processed_by: user.id,
    });
    return resp;
  };

  // Load menu items (manual only — no auto-load)
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const resp = (await api.menu.getAll()) as any;
        const items =
          resp?.data?.data?.menuItems ?? resp?.data?.menuItems ?? [];
        if (!Array.isArray(items) || items.length === 0) {
          if (cancelled) return;
          setMenuItems([]);
          setMenuMainCategoryById({});
          return;
        }
        if (cancelled) return;

        setMenuItems(items);

        const next = {} as any;
        for (const it of items) {
          const id = it?.id != null ? it.id : null;
          if (id === "") continue;
          const main = String(it?.main_category || "")
            .trim()
            .toLowerCase();
          if (!main) continue;
          next[id as any] = main;
        }
        setMenuMainCategoryById(next);
      } catch {
        // ignore
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch missing order details
  useEffect(() => {
    const candidateOrders = [
      ...(Array.isArray(dashboardData.ordersForPayment)
        ? dashboardData.ordersForPayment
        : []),
      ...(Array.isArray(dashboardData.recentPayments)
        ? dashboardData.recentPayments
        : []),
    ];

    const ordersById = new Map<number, any>();
    for (const entry of candidateOrders) {
      const id = resolveOrderId(entry);
      if (id == null) continue;
      ordersById.set(id, entry);
    }

    const missing = Array.from(ordersById.values()).filter((o: any) => {
      const orderId = resolveOrderId(o);
      if (orderId == null) return false;
      const existing = orderDetailsById?.[orderId];
      const hasItems = Array.isArray(o?.items) && o.items.length > 0;
      const existingHasItems =
        Array.isArray(existing?.items) && existing.items.length > 0;
      return !hasItems && !existingHasItems;
    });

    if (missing.length === 0) return;

    let cancelled = false;

    (async () => {
      const results = (await Promise.allSettled(
        missing
          .map((o: any) => resolveOrderId(o))
          .filter((id: number | null): id is number => id != null)
          .map((id: number) => api.orders.getById(id) as any),
      )) as any[];

      if (cancelled) return;

      setOrderDetailsById((prev: any) => {
        const next = { ...(prev || {}) } as any;
        for (const r of results) {
          if (r.status !== "fulfilled") continue;
          const order = r.value?.data?.data?.order ?? r.value?.data?.order;
          const orderId = resolveOrderId(order);
          if (orderId == null) continue;
          next[orderId] = order;
        }
        // rebuild index
        try {
          const byId: any = {};
          const byRemoteId: any = {};
          const byLocalId: any = {};
          for (const v of Object.values(next)) {
            const o: any = v || {};
            if (o?.id != null) byId[o.id] = o;
            if (o?.remote_id != null) byRemoteId[o.remote_id] = o;
            if (o?.localId != null) byLocalId[String(o.localId)] = o;
            if (o?.order_local_id != null)
              byLocalId[String(o.order_local_id)] = o;
          }
          setOrderIndex({ byId, byRemoteId, byLocalId });
        } catch (e) {
          // ignore
        }
        return next;
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [
    dashboardData.ordersForPayment,
    dashboardData.recentPayments,
    orderDetailsById,
    resolveOrderId,
  ]);

  // Modal states
  const [showReportsModal, setShowReportsModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [isBlockingPaymentUi, setIsBlockingPaymentUi] = useState(false);
  const [showConfirmProcessPaymentModal, setShowConfirmProcessPaymentModal] =
    useState(false);
  const [confirmProcessPaymentOrder, setConfirmProcessPaymentOrder] =
    useState<any>(null);
  const [paymentMethod, setPaymentMethod] = useState("cash");

  const [profileData, setProfileData] = useState<any>({
    full_name: user?.full_name || "",
    phone: "",
    address: "",
  });

  // Batch settle ("confirm all payments for a table") state — mirrors the
  // employees screen's handleSettleAll, generalized to an arbitrary order list
  // so it can be reused for whatever's currently table-filtered.
  const [settlingBatch, setSettlingBatch] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [showSettleTableModal, setShowSettleTableModal] = useState(false);

  // Fetch dashboard data on mount.
  // Render from local SQLite first so the screen is usable immediately, then
  // reconcile with the backend in the background. Previously the skeleton was
  // gated on the full remote payment-history pull, which could take many
  // seconds on tills with a large history (only-skeleton-shows symptom).
  useEffect(() => {
    let cancelled = false;
    const fetchData = async () => {
      setLoading(true);
      try {
        await refreshDashboardData({ localOnly: true });
      } finally {
        if (!cancelled) setLoading(false);
      }
      // Background reconcile — does not block the UI.
      void refreshDashboardData();
    };
    fetchData();
    return () => {
      cancelled = true;
    };
  }, [user?.id, refreshDashboardData]);

  // Refresh once background hydration / reconnect / manual sync completes.
  useSyncRefetch(() => {
    refreshDashboardData();
  });

  // Auto-refresh on two cadences so the on-screen lists stay live without
  // hammering the backend:
  //  • every 10 min — cheap local-only refresh (reads SQLite, no network).
  //  • every 1 hour — full remote reconcile (pulls the recent payment window).
  // Previously the full reconcile ran every 5 s, re-pulling and re-upserting
  // the payment history on every tick.
  useEffect(() => {
    const lightInterval = setInterval(() => {
      refreshDashboardData({ localOnly: true });
    }, 600000);
    const fullInterval = setInterval(() => {
      refreshDashboardData();
    }, 3600000);

    return () => {
      clearInterval(lightInterval);
      clearInterval(fullInterval);
    };
  }, [refreshDashboardData]);

  const handleConfirmProcessPaymentYes = async (
    orderArg: any,
    paymentMethodOverride?: string,
  ) => {
    const order = orderArg;
    if (!order) return;

    if (
      processingOrders.has(order.id) ||
      processingOrdersRef.current.has(order.id)
    )
      return;

    processingOrdersRef.current.add(order.id);
    flushSync(() => setIsBlockingPaymentUi(true));

    try {
      setProcessingOrders((prev: any) => new Set(prev).add(order.id));

      setDashboardData((prev: any) => ({
        ...prev,
        ordersForPayment: prev.ordersForPayment.filter(
          (o: any) => o.id !== order.id,
        ),
      }));

      const paymentData = {
        order_id: order.id,
        amount: order.total_amount,
        payment_method: paymentMethodOverride || paymentMethod || "cash",
        status: "paid",
        processed_by: user.id,
      };

      const createResp = (await api.payments.create(paymentData)) as any;
      const createdPayment = createResp?.data?.data?.payment;
      if (createdPayment?.id) {
        const confirmResp = await confirmPaymentOnly(createdPayment.id);
        const confirmedPayment =
          confirmResp?.data?.data?.payment ??
          confirmResp?.data?.payment ??
          null;

        if (confirmedPayment?.id) {
          setDashboardData((prev: any) => {
            const nextRecent = [
              confirmedPayment,
              ...(prev.recentPayments || []),
            ]
              .filter((p) => p && p.id != null)
              .slice(0, 10);
            const nextAll = [
              confirmedPayment,
              ...(prev.paymentsAll || []),
            ].filter((p) => p && p.id != null);
            return {
              ...prev,
              recentPayments: nextRecent,
              paymentsAll: nextAll,
            };
          });
        }
      }

      toast.success("Payment saved");
      refreshDashboardData();
      syncEngine.notifyListeners();
    } catch (error: any) {
      console.error("Error confirming payment:", error);

      if (
        error.response?.status === 400 &&
        error.response?.data?.message?.includes("already exists")
      ) {
        toast.error("This order is already paid.");
      } else {
        toast.error(friendlyError(error, "Couldn't take the payment. Please try again."));
      }

      refreshDashboardData();
    } finally {
      setIsBlockingPaymentUi(false);
      processingOrdersRef.current.delete(order.id);
      setProcessingOrders((prev: any) => {
        const next = new Set(prev);
        next.delete(order.id);
        return next;
      });
    }
  };

  const openProcessPaymentConfirm = (order: any) => {
    if (!order) return;
    if (isBlockingPaymentUi) return;
    if (
      processingOrders.has(order.id) ||
      processingOrdersRef.current.has(order.id)
    )
      return;
    setConfirmProcessPaymentOrder(order);
    setShowConfirmProcessPaymentModal(true);
  };

  const toggleRecentPaymentDetails = async (payment: any) => {
    const paymentId = payment?.id;
    if (!paymentId) return;

    const orderId = resolveOrderId(payment);
    const orderIdKey = orderId != null ? String(orderId) : null;

    setExpandedRecentPaymentIds((prev: any) => {
      const next = new Set(prev || []);
      if (next.has(paymentId)) next.delete(paymentId);
      else next.add(paymentId);
      return next;
    });

    if (orderId == null) return;
    const existing = orderDetailsById?.[orderId as any];
    if (existing) return;

    if (orderIdKey && loadingRecentPaymentOrderIds.has(orderIdKey)) return;

    setLoadingRecentPaymentOrderIds((prev: any) => {
      const next = new Set(prev || []);
      if (orderIdKey) next.add(orderIdKey);
      return next;
    });

    try {
      const resp = (await api.orders.getById(orderId as any)) as any;
      const order = resp?.data?.data?.order ?? resp?.data?.order;
      const normalizedOrderId = resolveOrderId(order);
      if (normalizedOrderId != null) {
        setOrderDetailsById((prev: any) => {
          const next = { ...(prev || {}), [normalizedOrderId]: order } as any;
          try {
            const byId: any = {};
            const byRemoteId: any = {};
            const byLocalId: any = {};
            for (const v of Object.values(next)) {
              const o: any = v || {};
              if (o?.id != null) byId[o.id] = o;
              if (o?.remote_id != null) byRemoteId[o.remote_id] = o;
              if (o?.localId != null) byLocalId[String(o.localId)] = o;
              if (o?.order_local_id != null)
                byLocalId[String(o.order_local_id)] = o;
            }
            setOrderIndex({ byId, byRemoteId, byLocalId });
          } catch (e) {
            // ignore
          }
          return next;
        });
      }
    } catch (e) {
    } finally {
      setLoadingRecentPaymentOrderIds((prev: any) => {
        const next = new Set(prev || []);
        if (orderIdKey) next.delete(orderIdKey);
        return next;
      });
    }
  };

  const updateProfile = async () => {
    if (!syncStatus.online || !isOnline()) {
      toast.error(
        "No internet. Connect to change your profile.",
      );
      return;
    }
    try {
      await api.auth.updateProfile(user.id, profileData);
      toast.success("Profile saved");
      setShowProfileModal(false);
    } catch (error) {
      console.error("Error updating profile:", error);
      toast.error(friendlyError(error, "Couldn't save your profile. Please try again."));
    }
  };

  // Confirm every order in `orders`, one after another. Used by the table
  // selector's "Confirm all payments for Table N" action.
  const handleSettleOrders = async (orders: any[], method: string) => {
    if (settlingBatch) return;
    const list = (Array.isArray(orders) ? orders : []).filter(
      (o: any) =>
        !processingOrders.has(o.id) && !processingOrdersRef.current.has(o.id),
    );
    if (list.length === 0) return;

    setSettlingBatch(true);
    setBatchProgress({ done: 0, total: list.length });
    let ok = 0;
    let fail = 0;

    // Sequential — avoids hammering the backend and racing the auto-refresh.
    for (let i = 0; i < list.length; i++) {
      const order = list[i];
      try {
        setDashboardData((prev: any) => ({
          ...prev,
          ordersForPayment: prev.ordersForPayment.filter(
            (o: any) => o.id !== order.id,
          ),
        }));

        const createResp = (await api.payments.create({
          order_id: order.id,
          amount: order.total_amount,
          payment_method: method,
          status: method === "cash" ? "paid" : "pending",
          processed_by: user.id,
        })) as any;
        const createdPayment = createResp?.data?.data?.payment;
        if (createdPayment?.id) {
          await confirmPaymentOnly(createdPayment.id);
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
          fail += 1;
        }
      } finally {
        setBatchProgress({ done: i + 1, total: list.length });
      }
    }

    setSettlingBatch(false);
    setShowSettleTableModal(false);
    setBatchProgress(null);

    if (fail === 0) toast.success(`Paid ${ok} order${ok === 1 ? "" : "s"}`);
    else if (ok === 0)
      toast.error(`Couldn't take payment for ${fail} order${fail === 1 ? "" : "s"}. Please try again.`);
    else toast(`Paid ${ok}. ${fail} didn't go through. Please try again.`);

    refreshDashboardData();
    syncEngine.notifyListeners();
  };

  const confirmCashPayment = (order: any, selectedPaymentMethod?: string) => {
    if (!order) return;
    if (isBlockingPaymentUi) return;
    if (
      processingOrders.has(order.id) ||
      processingOrdersRef.current.has(order.id)
    )
      return;

    flushSync(() => setIsBlockingPaymentUi(true));
    setShowConfirmProcessPaymentModal(false);
    setConfirmProcessPaymentOrder(null);
    handleConfirmProcessPaymentYes(order, selectedPaymentMethod);
  };

  const ordersForPaymentSorted = useMemo(() => {
    const list = Array.isArray(dashboardData.ordersForPayment)
      ? dashboardData.ordersForPayment
      : [];
    return list.slice().sort((a: any, b: any) => {
      const ad = new Date(a?.created_at || a?.updated_at);
      const bd = new Date(b?.created_at || b?.updated_at);
      const at = Number.isNaN(ad.getTime()) ? null : ad.getTime();
      const bt = Number.isNaN(bd.getTime()) ? null : bd.getTime();
      if (at != null && bt != null) return bt - at;
      if (at != null) return -1;
      if (bt != null) return 1;
      return (b?.id || 0) - (a?.id || 0);
    });
  }, [dashboardData.ordersForPayment]);

  return {
    loading,
    dashboardData,
    syncStatus,
    orderDetailsById,
    setOrderDetailsById,
    expandedRecentPaymentIds,
    loadingRecentPaymentOrderIds,
    processingOrders,
    isBlockingPaymentUi,
    setIsBlockingPaymentUi,
    showReportsModal,
    setShowReportsModal,
    showProfileModal,
    setShowProfileModal,
    showConfirmProcessPaymentModal,
    setShowConfirmProcessPaymentModal,
    confirmProcessPaymentOrder,
    setConfirmProcessPaymentOrder,
    paymentMethod,
    setPaymentMethod,
    profileData,
    setProfileData,
    menuItems,
    menuMainCategoryById,
    handleManualSync,
    manualSyncing,
    refreshDashboardData,
    handleConfirmProcessPaymentYes,
    openProcessPaymentConfirm,
    toggleRecentPaymentDetails,
    updateProfile,
    confirmCashPayment,
    ordersForPaymentSorted,
    orderIndex,
    settlingBatch,
    batchProgress,
    showSettleTableModal,
    setShowSettleTableModal,
    handleSettleOrders,
  };
};
