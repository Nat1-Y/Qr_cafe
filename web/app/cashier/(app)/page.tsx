"use client";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LogOut, RefreshCw, UserCog, Users, X, Building2, QrCode } from "@/components/icons";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import StatsCard from "@/components/waiter/StatsCard";
import { useMediaQuery } from "@/hooks/use-media-query";
import { formatETB } from "@/lib/format";
import { useCashierAuth } from "@/components/cashier/auth-context";
import { cashierServices } from "@/lib/cashier/api";
import { AddItemsToOrderDialog } from "@/components/cashier/AddItemsToOrderDialog";
import { friendlyError } from "@/lib/errors";
import { getDeviceToken } from "@/lib/cashier/device";
import { qrStaffApi } from "@/lib/staff/qr-live";
import { QrStaffAlerts } from "@/components/staff/QrStaffAlerts";
import {
  buildSettleTasks,
  localDay,
  prettyDept,
  settleKey,
  settleTotal,
  type QueueOrder,
  type SettleTask,
} from "@/lib/cashier/queue";
import { cancelOrder, paymentsResultMessage, takePayment, takePayments } from "@/lib/cashier/settle";
import { useCancelPinRequired, useDeptLabels } from "@/components/cashier/queue/hooks";
import { QueueOrderRow } from "@/components/cashier/queue/QueueOrderRow";
import { ChargeBody } from "@/components/cashier/queue/ChargeBody";
import { RecentPaymentsCard } from "@/components/cashier/queue/RecentPaymentsCard";
import { CancelOrderDialog } from "@/components/cashier/queue/CancelOrderDialog";
import { SettleManyDialog } from "@/components/cashier/queue/SettleManyDialog";

const POLL_MS = 7000;

export default function CashierQueuePage() {
  const router = useRouter();
  const { user, logout } = useCashierAuth();

  const departments = user?.departments ?? [];
  const isAttached = departments.length > 0;
  const departmentsKey = useMemo(() => departments.join(","), [departments]);

  // Per-role history lookback (days back; null/absent = unlimited). A 0-day
  // cashier only ever sees today, so the "yesterday" tab is hidden for them.
  const lookbackDays = user?.history_lookback_days ?? null;
  const allowYesterday = lookbackDays == null || lookbackDays >= 1;
  const rangeOptions = allowYesterday ? (["today", "yesterday"] as const) : (["today"] as const);

  const deptLabels = useDeptLabels();
  const cancelPinRequired = useCancelPinRequired();

  const [orders, setOrders] = useState<QueueOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [processing, setProcessing] = useState<Set<string>>(new Set());

  const [range, setRange] = useState<"today" | "yesterday">("today");
  const [payments, setPayments] = useState<any[]>([]);

  const [confirmTarget, setConfirmTarget] = useState<SettleTask | null>(null);
  const [confirmMethod, setConfirmMethod] = useState("cash");
  // On wide screens the charge panel is docked beside the queue; below that it opens as a dialog.
  const isWide = useMediaQuery("(min-width: 1024px)");
  // True from the instant a confirm is submitted until it settles — blocks a
  // second click from firing a duplicate payment within the same render tick.
  const submittingRef = useRef(false);
  const [cancelTarget, setCancelTarget] = useState<QueueOrder | null>(null);
  const [addItemsTarget, setAddItemsTarget] = useState<QueueOrder | null>(null);

  // ── Table selector ─────────────────────────────────────────────────────────
  const [selectedTable, setSelectedTable] = useState<number | null>(null);
  const [settleTableOpen, setSettleTableOpen] = useState(false);
  const [settlingTable, setSettlingTable] = useState(false);
  const [settleProgress, setSettleProgress] = useState<{ done: number; total: number } | null>(null);

  const markBusy = (key: string, busy: boolean) =>
    setProcessing((prev) => {
      const next = new Set(prev);
      if (busy) next.add(key);
      else next.delete(key);
      return next;
    });

  // ── Queue ──────────────────────────────────────────────────────────────────
  const loadQueue = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setRefreshing(true);
      try {
        const res: any = await cashierServices.orders.getCashierQueue(
          departmentsKey ? departmentsKey.split(",") : [],
        );
        const payload = res?.data ?? res;
        const list = payload?.data?.orders ?? payload?.orders ?? [];
        setOrders(Array.isArray(list) ? list : []);
      } catch (err: any) {
        if (showSpinner) toast.error(friendlyError(err, "Couldn't load orders. Please try again."));
      } finally {
        setLoading(false);
        if (showSpinner) setRefreshing(false);
      }
    },
    [departmentsKey],
  );

  const loadRef = useRef(loadQueue);
  loadRef.current = loadQueue;

  // QR orders: live alerts use this device's token; accepting releases a held order to print.
  const staffAuth = useMemo(() => ({ deviceToken: getDeviceToken() }), []);
  const acceptQrOrder = useCallback(
    async (order: QueueOrder) => {
      try {
        await qrStaffApi.accept(staffAuth, order.id);
        toast.success(`Order #${order.order_number ?? ""} accepted. It's printing now.`);
        await loadRef.current(false);
      } catch (err) {
        toast.error(friendlyError(err, "Couldn't accept the order. Please try again."));
      }
    },
    [staffAuth],
  );
  useEffect(() => {
    loadRef.current(false);
    const t = setInterval(() => loadRef.current(false), POLL_MS);
    return () => clearInterval(t);
  }, [departmentsKey]);

  // ── Recent payments (date-windowed ledger) ─────────────────────────────────
  const loadPayments = useCallback(async () => {
    // Guard against a stale "yesterday" range for a today-only cashier.
    const effectiveRange = range === "yesterday" && !allowYesterday ? "today" : range;
    const day = effectiveRange === "today" ? localDay(0) : localDay(1);
    try {
      const res: any = await cashierServices.payments.history({
        date_from: day,
        date_to: day,
        limit: 100,
        // Only money staff took. Guests who paid online by phone are not
        // cashier money; the owner sees those under Customer payments.
        channel: "staff",
      });
      const payload = res?.data ?? res;
      const list = payload?.data?.payments ?? payload?.payments ?? [];
      const filtered = (Array.isArray(list) ? list : []).filter((p: any) => {
        if (!isAttached) return true;
        const dept = String(p?.meta?.department || "").trim().toLowerCase();
        return p?.meta?.scope === "department" && departments.includes(dept);
      });
      setPayments(filtered);
    } catch {
      setPayments([]);
    }
  }, [range, isAttached, departments, allowYesterday]);

  const paymentsRef = useRef(loadPayments);
  paymentsRef.current = loadPayments;
  useEffect(() => {
    paymentsRef.current();
    const t = setInterval(() => paymentsRef.current(), POLL_MS * 2);
    return () => clearInterval(t);
  }, [range, departmentsKey]);

  // ── Derived stats ──────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const paid = payments.filter((p) => String(p?.status || "").toLowerCase() === "paid");
    const revenue = paid.reduce((s, p) => s + (Number(p?.amount) || 0), 0);
    const pending = settleTotal(buildSettleTasks(orders, isAttached));
    return { count: paid.length, revenue, pending };
  }, [payments, orders, isAttached]);

  const refreshAll = useCallback(() => {
    loadQueue(true);
    loadPayments();
  }, [loadQueue, loadPayments]);

  // ── Table selector ─────────────────────────────────────────────────────────
  // Distinct table numbers present in the live queue, each with its order count.
  const tableSummaries = useMemo(() => {
    const map = new Map<number, { count: number; total: number }>();
    for (const o of orders) {
      if (o.table_number == null) continue;
      const entry = map.get(o.table_number) ?? { count: 0, total: 0 };
      entry.count += 1;
      entry.total += Number(o.total_amount) || 0;
      map.set(o.table_number, entry);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([table_number, v]) => ({ table_number, ...v }));
  }, [orders]);

  // Drop the filter automatically once its table has no orders left (e.g. all
  // settled), so the aggregate card doesn't linger empty.
  useEffect(() => {
    if (selectedTable != null && !orders.some((o) => o.table_number === selectedTable)) {
      setSelectedTable(null);
    }
  }, [orders, selectedTable]);

  const filteredOrders = useMemo(
    () => (selectedTable == null ? orders : orders.filter((o) => o.table_number === selectedTable)),
    [orders, selectedTable],
  );

  // Every outstanding payment for the selected table.
  const tableSettleTasks = useMemo(
    () => (selectedTable == null ? [] : buildSettleTasks(filteredOrders, isAttached)),
    [filteredOrders, isAttached, selectedTable],
  );
  const tableSettleTotal = useMemo(() => settleTotal(tableSettleTasks), [tableSettleTasks]);

  const doSettleTable = useCallback(async () => {
    const tasks = tableSettleTasks;
    const table = selectedTable;
    if (tasks.length === 0 || settlingTable) return;
    setSettlingTable(true);
    setSettleProgress({ done: 0, total: tasks.length });
    const result = await takePayments(tasks, confirmMethod, user?.id, (done, total) =>
      setSettleProgress({ done, total }),
    );
    setSettlingTable(false);
    setSettleTableOpen(false);
    setSettleProgress(null);
    const msg = paymentsResultMessage(result, ` for Table ${table}`);
    toast[msg.kind](msg.text);
    loadQueue(false);
    loadPayments();
  }, [tableSettleTasks, settlingTable, confirmMethod, user?.id, selectedTable, loadQueue, loadPayments]);

  // ── Actions ────────────────────────────────────────────────────────────────
  const openConfirm = useCallback((target: SettleTask) => {
    setConfirmMethod("cash");
    setConfirmTarget(target);
  }, []);

  const doConfirm = useCallback(async () => {
    if (!confirmTarget) return;
    // Synchronous re-entrancy guard. `processing` is React state, so two clicks
    // fired in the same tick both read it as empty and would each submit a
    // payment (a real source of duplicate rows). A ref flips immediately, so the
    // second click is dropped before any request goes out.
    if (submittingRef.current) return;
    submittingRef.current = true;
    const task = confirmTarget;
    const order = task.order;
    const key = settleKey(task);
    if (processing.has(key)) {
      submittingRef.current = false;
      return;
    }
    markBusy(key, true);
    setConfirmTarget(null);
    // Take it off the queue right away; the refresh below brings back anything that failed.
    if (task.kind === "department") {
      const dept = task.due.department;
      setOrders((prev) =>
        prev
          .map((o) =>
            o.id === order.id
              ? { ...o, department_dues: (o.department_dues ?? []).filter((d) => d.department !== dept) }
              : o,
          )
          .filter((o) => (o.department_dues ?? []).some((d) => !d.settled)),
      );
    } else {
      setOrders((prev) => prev.filter((o) => o.id !== order.id));
    }
    try {
      await takePayment(task, confirmMethod, user?.id);
      toast.success(
        task.kind === "department"
          ? `${prettyDept(task.due.department, deptLabels)} paid — ${formatETB(task.due.subtotal)}`
          : `Order #${order.order_number ?? ""} paid — ${formatETB(order.total_amount)}`,
      );
    } catch (err: any) {
      toast.error(friendlyError(err, "Couldn't take the payment. Please try again."));
    } finally {
      submittingRef.current = false;
      markBusy(key, false);
      loadQueue(false);
      loadPayments();
    }
  }, [confirmTarget, confirmMethod, processing, user?.id, deptLabels, loadQueue, loadPayments]);

  // Called by the cancel dialog once the manager PIN (if any) is checked.
  const doCancel = useCallback(
    async (order: QueueOrder) => {
      const key = `cancel:${order.id}`;
      if (processing.has(key)) return;
      markBusy(key, true);
      setOrders((prev) => prev.filter((o) => o.id !== order.id));
      try {
        await cancelOrder(order, user?.id);
        toast.success(`Order #${order.order_number ?? ""} cancelled`);
      } catch (err: any) {
        toast.error(friendlyError(err, "Couldn't cancel the order. Please try again."));
      } finally {
        markBusy(key, false);
        loadQueue(false);
      }
    },
    [processing, user?.id, loadQueue],
  );

  const onLogout = useCallback(() => {
    logout();
    router.replace("/cashier/login");
  }, [logout, router]);

  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  const confirmKey = confirmTarget ? settleKey(confirmTarget) : null;
  const confirmTitle = confirmTarget
    ? `#${confirmTarget.order.order_number ?? ""}${confirmTarget.order.table_number != null ? ` · Table ${confirmTarget.order.table_number}` : ""}`
    : "";
  const confirmHint =
    confirmTarget?.kind === "department"
      ? `${prettyDept(confirmTarget.due.department, deptLabels)} only. Pick how the guest paid.`
      : "Pick how the guest paid, then confirm.";
  const confirmBusy = !confirmKey || processing.has(confirmKey);
  const chargeBody = confirmTarget ? (
    <ChargeBody task={confirmTarget} method={confirmMethod} onMethodChange={setConfirmMethod} />
  ) : null;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      {/* Header row: who is on the till, where to go */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="eyebrow mb-1">{user?.full_name || user?.username || "Cashier"}</p>
          <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-title">Till</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {today} · {orders.length} waiting for payment
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {isAttached ? (
              departments.map((d) => (
                <Badge key={d} variant="default">
                  {prettyDept(d, deptLabels)}
                </Badge>
              ))
            ) : (
              <Badge variant="muted">All sections</Badge>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={refreshAll} disabled={refreshing}>
            <RefreshCw className={refreshing ? "animate-spin" : undefined} />
            Refresh
          </Button>
          <Button variant="ghost" asChild>
            <Link href="/cashier/employees">
              <Users />
              Waiters
            </Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link href="/cashier/customer-orders">
              <QrCode />
              Customer orders
            </Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link href="/cashier/organizations">
              <Building2 />
              Company accounts
            </Link>
          </Button>
          <Button variant="ghost" size="icon" asChild aria-label="Profile">
            <Link href="/cashier/profile">
              <UserCog />
            </Link>
          </Button>
          <Button variant="ghost" size="icon" onClick={onLogout} aria-label="Sign out" title="Sign out">
            <LogOut />
          </Button>
        </div>
      </div>

      {/* Guest requests from QR tables; new QR orders chime and refresh the queue */}
      <QrStaffAlerts auth={staffAuth} onNewQrOrder={() => loadRef.current(false)} />

      {/* KPI row */}
      <section className="space-y-3">
        <div
          role="tablist"
          aria-label="Day"
          className="inline-flex h-10 items-center gap-0.5 rounded-full border border-border bg-card p-1">
          {rangeOptions.map((r) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={range === r}
              onClick={() => setRange(r)}
              className={
                range === r
                  ? "h-8 rounded-full bg-highlight px-4 text-sm font-semibold text-highlight-foreground"
                  : "h-8 rounded-full px-4 text-sm font-semibold text-muted-foreground hover:text-foreground"
              }>
              {r === "today" ? "Today" : "Yesterday"}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatsCard title="Payments taken" value={stats.count} />
          <StatsCard title="Money in" value={formatETB(stats.revenue)} variant="success" />
          <StatsCard title="Waiting to be paid" value={formatETB(stats.pending)} />
        </div>
      </section>

      {/* Live orders (60%), current order and recent payments (40%) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <Card className="gap-0 overflow-hidden py-0">
          <div className="space-y-3 border-b border-border px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-section text-foreground">Waiting for payment</h2>
                <p className="text-meta text-muted-foreground">Orders sent by waiters, newest first.</p>
              </div>
              <span className="shrink-0 rounded-full bg-highlight px-2.5 py-0.5 text-eyebrow text-highlight-foreground">
                {orders.length} {orders.length === 1 ? "order" : "orders"}
              </span>
            </div>
            {tableSummaries.length > 0 ? (
              <select
                value={selectedTable == null ? "" : String(selectedTable)}
                onChange={(e) => setSelectedTable(e.target.value ? Number(e.target.value) : null)}
                aria-label="Show one table"
                className="h-10 rounded-full border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50 w-full sm:w-56">
                <option value="">All tables</option>
                {tableSummaries.map((t) => (
                  <option key={t.table_number} value={t.table_number}>
                    Table {t.table_number} ({t.count} {t.count === 1 ? "order" : "orders"})
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {selectedTable != null ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-highlight/30 px-5 py-4">
              <div>
                <p className="font-semibold text-foreground">Table {selectedTable}</p>
                <p className="text-meta text-muted-foreground">
                  {filteredOrders.length} {filteredOrders.length === 1 ? "order" : "orders"} ·{" "}
                  {formatETB(tableSettleTotal)} to pay{isAttached ? " for your section" : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="icon-sm" onClick={() => setSelectedTable(null)} aria-label="Show all tables">
                  <X />
                </Button>
                <Button
                  disabled={tableSettleTasks.length === 0 || settlingTable}
                  onClick={() => {
                    setConfirmMethod("cash");
                    setSettleTableOpen(true);
                  }}>
                  Confirm all for Table {selectedTable}
                </Button>
              </div>
            </div>
          ) : null}

          {loading ? (
            <div className="space-y-3 p-5">
              {[...Array(3)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : filteredOrders.length === 0 ? (
            <p className="px-5 py-12 text-center text-sm text-muted-foreground">
              {selectedTable != null
                ? `Nothing waiting on Table ${selectedTable}.`
                : "Nothing waiting. New orders show up here."}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {filteredOrders.map((order) => (
                <QueueOrderRow
                  key={order.id}
                  order={order}
                  bySection={isAttached}
                  deptLabels={deptLabels}
                  processing={processing}
                  selected={confirmTarget?.order.id === order.id}
                  onConfirm={openConfirm}
                  onAddItems={setAddItemsTarget}
                  onCancel={setCancelTarget}
                  onAcceptQr={(o) => void acceptQrOrder(o)}
                />
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-6 lg:sticky lg:top-6">
          {/* Current order: docked on wide screens */}
          <Card className="hidden gap-0 overflow-hidden py-0 lg:block">
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <p className="eyebrow">Current order</p>
                <h2 className="truncate text-section text-foreground">{confirmTarget ? confirmTitle : "No order picked"}</h2>
                {confirmTarget ? <p className="text-meta text-muted-foreground">{confirmHint}</p> : null}
              </div>
              {confirmTarget ? (
                <Button variant="ghost" size="icon-sm" onClick={() => setConfirmTarget(null)} aria-label="Close current order">
                  <X />
                </Button>
              ) : null}
            </div>
            {confirmTarget ? (
              <div className="space-y-5 px-5 py-4">
                {chargeBody}
                <Button size="charge" className="w-full" onClick={doConfirm} disabled={confirmBusy}>
                  {confirmKey && processing.has(confirmKey) ? "Confirming…" : "Confirm"}
                </Button>
              </div>
            ) : (
              <p className="px-5 py-10 text-center text-sm text-muted-foreground">
                Tap Confirm on an order to take payment here.
              </p>
            )}
          </Card>

          <RecentPaymentsCard
            payments={payments}
            dayLabel={range === "today" ? "today" : "yesterday"}
            deptLabels={deptLabels}
          />
        </div>
      </div>

      {/* Confirm payment modal (narrow screens) */}
      <Dialog open={!!confirmTarget && !isWide} onOpenChange={(o) => !o && setConfirmTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <p className="eyebrow">Current order</p>
            <DialogTitle className="text-[22px] leading-tight">{confirmTitle}</DialogTitle>
            <DialogDescription>{confirmHint}</DialogDescription>
          </DialogHeader>
          {chargeBody}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmTarget(null)}>
              Cancel
            </Button>
            <Button onClick={doConfirm} disabled={confirmBusy}>
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SettleManyDialog
        open={settleTableOpen}
        onClose={() => setSettleTableOpen(false)}
        eyebrow="Confirm all"
        title={`Table ${selectedTable}`}
        description={
          <>
            {tableSettleTasks.length} {tableSettleTasks.length === 1 ? "payment" : "payments"}
            {isAttached ? " for your section" : ""} will be saved. You can&apos;t undo this.
          </>
        }
        count={tableSettleTasks.length}
        total={tableSettleTotal}
        method={confirmMethod}
        onMethodChange={setConfirmMethod}
        busy={settlingTable}
        progress={settleProgress}
        onConfirm={doSettleTable}
      />

      <CancelOrderDialog
        order={cancelTarget}
        pinRequired={cancelPinRequired}
        onClose={() => setCancelTarget(null)}
        onConfirm={(o) => void doCancel(o)}
      />

      <AddItemsToOrderDialog
        order={addItemsTarget}
        open={!!addItemsTarget}
        onOpenChange={(open) => !open && setAddItemsTarget(null)}
        currentUserId={user?.id}
        formatCurrency={formatETB}
        onSaved={() => loadQueue(true)}
      />
    </div>
  );
}
