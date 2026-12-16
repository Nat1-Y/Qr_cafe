"use client";
import { t, tn } from "@/lib/i18n";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */

// The cashier's Waiters page: pick a waiter, see their orders, take payment.
// A cashier who works for some sections sees only those sections here too: the
// server cuts every order down to their items and money, and one payment covers
// all their sections in the order. Everyone else pays whole orders.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";
import { ArrowLeft, CheckCircle2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/input";
import { DateFilterBar, todayIso, type DateRange } from "@/components/date-filter-bar";
import { PageHeader } from "@/components/page-header";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import StatsCard from "@/components/waiter/StatsCard";
import { useCashierAuth } from "@/components/cashier/auth-context";
import { cashierServices } from "@/lib/cashier/api";
import { AddItemsToOrderDialog } from "@/components/cashier/AddItemsToOrderDialog";
import { roleLabel } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { formatETB } from "@/lib/format";
import { buildSettleTasks, localDay, settleTotal, type QueueOrder } from "@/lib/cashier/queue";
import { cancelOrder, paymentsResultMessage, takePayment, takePayments } from "@/lib/cashier/settle";
import { useCancelPinRequired } from "@/components/cashier/queue/hooks";
import { PaymentMethodPicker } from "@/components/cashier/queue/PaymentMethodPicker";
import { CancelOrderDialog } from "@/components/cashier/queue/CancelOrderDialog";
import { SettleManyDialog } from "@/components/cashier/queue/SettleManyDialog";
import { WaiterPicker, type Employee } from "@/components/cashier/waiters/WaiterPicker";
import { WaiterQueueCard } from "@/components/cashier/waiters/WaiterQueueCard";
import { WaiterOrderList } from "@/components/cashier/waiters/WaiterOrderList";
import { waiterStats } from "@/components/cashier/waiters/stats";

const ordersFrom = (res: PromiseSettledResult<unknown>): any[] => {
  if (res.status !== "fulfilled") return [];
  const v = res.value as any;
  const list = v?.data?.data?.orders ?? v?.data?.orders ?? [];
  return Array.isArray(list) ? list : [];
};

export default function CashierEmployeesPage() {
  const { user } = useCashierAuth();

  // Per-role history lookback floor (YYYY-MM-DD). Empty = unlimited. The portal
  // uses a device token (no JWT role), so the window is enforced client-side.
  const lookbackDays = user?.history_lookback_days ?? null;
  const historyFloor = useMemo(() => (lookbackDays == null ? "" : localDay(lookbackDays)), [lookbackDays]);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  const [search, setSearch] = useState("");

  const [selectedId, setSelectedId] = useState<string>("");
  const [range, setRange] = useState<DateRange>(() => ({ from: todayIso(), to: todayIso() }));
  const [tableFilter, setTableFilter] = useState("");

  const [queueOrders, setQueueOrders] = useState<QueueOrder[]>([]);
  const [employeeOrders, setEmployeeOrders] = useState<any[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [processing, setProcessing] = useState<Set<string>>(new Set());

  const cancelPinRequired = useCancelPinRequired();
  const [confirmOrder, setConfirmOrder] = useState<QueueOrder | null>(null);
  const [confirmMethod, setConfirmMethod] = useState("cash");
  const [cancelTarget, setCancelTarget] = useState<QueueOrder | null>(null);
  const [addItemsTarget, setAddItemsTarget] = useState<QueueOrder | null>(null);

  // Pay-all (batch) state.
  const [settleAllOpen, setSettleAllOpen] = useState(false);
  const [settlingAll, setSettlingAll] = useState(false);
  const [settleProgress, setSettleProgress] = useState<{ done: number; total: number } | null>(null);

  const markBusy = (key: string, busy: boolean) =>
    setProcessing((prev) => {
      const next = new Set(prev);
      if (busy) next.add(key);
      else next.delete(key);
      return next;
    });

  // ── Employees ──────────────────────────────────────────────────────────────
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res: any = await cashierServices.users.getWaiters();
        const list = res?.data?.data?.users ?? res?.data?.users ?? [];
        const arr: Employee[] = (Array.isArray(list) ? list : []).map((u: any) => ({
          id: u.id,
          username: u.username,
          full_name: u.full_name || u.name || u.username || "Unknown",
          role: u.role || "cafe_waiter",
          is_active: u.is_active !== false,
        }));
        if (active) setEmployees(arr);
      } catch {
        if (active) toast.error("Couldn't load waiters. Please try again.");
      } finally {
        if (active) setLoadingEmployees(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const filteredEmployees = useMemo(() => {
    const term = search.toLowerCase().trim();
    if (!term) return employees;
    return employees.filter(
      (e) =>
        e.full_name.toLowerCase().includes(term) ||
        (e.username || "").toLowerCase().includes(term) ||
        e.role.toLowerCase().includes(term),
    );
  }, [employees, search]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedId) || null,
    [employees, selectedId],
  );

  // ── Per-employee data ──────────────────────────────────────────────────────
  const fetchEmployeeData = useCallback(
    async (employeeId: string, spinner = false) => {
      if (spinner) setLoadingDetail(true);
      try {
        const [queueRes, allRes] = await Promise.allSettled([
          // Orders waiting for payment, for this waiter only.
          // Guests' own (QR) orders live on the Customer orders page, not here.
          cashierServices.orders.getCashierQueue([], employeeId, "qr"),
          // Full history for stats + order list (within the cashier's window).
          cashierServices.orders.getAll({
            type: "cafe",
            employee_id: employeeId,
            exclude_source: "qr",
            ...(historyFloor ? { date_from: historyFloor } : {}),
          }),
        ]);
        setQueueOrders(ordersFrom(queueRes));
        setEmployeeOrders(ordersFrom(allRes));
      } finally {
        if (spinner) setLoadingDetail(false);
      }
    },
    [historyFloor],
  );

  useEffect(() => {
    if (!selectedId) {
      setQueueOrders([]);
      setEmployeeOrders([]);
      return;
    }
    fetchEmployeeData(selectedId, true).catch(() =>
      toast.error("Couldn't load this waiter's orders. Please try again."),
    );
  }, [selectedId, fetchEmployeeData]);

  const refresh = useCallback(() => {
    if (selectedId) fetchEmployeeData(selectedId).catch(() => {});
  }, [selectedId, fetchEmployeeData]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (!selectedId) return;
    const t = setInterval(() => refreshRef.current(), 6000);
    return () => clearInterval(t);
  }, [selectedId]);

  const stats = useMemo(() => waiterStats(employeeOrders, range), [employeeOrders, range]);

  const visibleQueue = useMemo(
    () =>
      queueOrders
        .filter((o) =>
          tableFilter ? String(o?.table_number || "").toLowerCase().includes(tableFilter.toLowerCase()) : true,
        )
        .slice()
        .sort(
          (a, b) =>
            new Date((b?.created_at || b?.updated_at) as string).getTime() -
            new Date((a?.created_at || a?.updated_at) as string).getTime(),
        ),
    [queueOrders, tableFilter],
  );

  const payAllTasks = useMemo(() => buildSettleTasks(visibleQueue, false), [visibleQueue]);
  const payAllTotal = useMemo(() => settleTotal(payAllTasks), [payAllTasks]);

  // ── Actions ────────────────────────────────────────────────────────────────
  const doSettleAll = useCallback(async () => {
    if (payAllTasks.length === 0 || settlingAll) return;
    setSettlingAll(true);
    setSettleProgress({ done: 0, total: payAllTasks.length });
    const result = await takePayments(payAllTasks, confirmMethod, user?.id, (done, total) =>
      setSettleProgress({ done, total }),
    );
    setSettlingAll(false);
    setSettleAllOpen(false);
    setSettleProgress(null);
    const msg = paymentsResultMessage(result);
    toast[msg.kind](msg.text);
    refresh();
  }, [payAllTasks, settlingAll, confirmMethod, user?.id, refresh]);

  const doConfirm = useCallback(async () => {
    const order = confirmOrder;
    if (!order || processing.has(order.id)) return;
    markBusy(order.id, true);
    setConfirmOrder(null);
    setQueueOrders((prev) => prev.filter((o) => o.id !== order.id));
    try {
      await takePayment({ kind: "whole", order }, confirmMethod, user?.id);
      toast.success("Payment saved");
    } catch (err: any) {
      toast.error(friendlyError(err, "Couldn't take the payment. Please try again."));
    } finally {
      markBusy(order.id, false);
      refresh();
    }
  }, [confirmOrder, confirmMethod, processing, user?.id, refresh]);

  // Called by the cancel dialog once the manager PIN (if any) is checked.
  const doCancel = useCallback(
    async (order: QueueOrder) => {
      if (processing.has(order.id)) return;
      markBusy(order.id, true);
      setQueueOrders((prev) => prev.filter((o) => o.id !== order.id));
      try {
        await cancelOrder(order, user?.id);
        toast.success("Order cancelled");
      } catch (err: any) {
        toast.error(friendlyError(err, "Couldn't cancel the order. Please try again."));
      } finally {
        markBusy(order.id, false);
        refresh();
      }
    },
    [processing, user?.id, refresh],
  );

  // ── Render: pick a waiter ──────────────────────────────────────────────────
  if (!selectedId) {
    return (
      <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
        <PageHeader
          title="Waiters"
          description="Pick a waiter to see their orders and payments."
          action={
            <>
              <SearchInput
                placeholder="Find a waiter"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                wrapperClassName="w-full sm:w-64"
              />
              <Button variant="outline" asChild>
                <Link href="/cashier">
                  <ArrowLeft />
                  Till
                </Link>
              </Button>
            </>
          }
        />
        <WaiterPicker
          employees={filteredEmployees}
          loading={loadingEmployees}
          onPick={(id) => {
            setSelectedId(id);
            setTableFilter("");
          }}
        />
      </div>
    );
  }

  // ── Render: one waiter ─────────────────────────────────────────────────────
  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      <PageHeader
        eyebrow={<span>{roleLabel(selectedEmployee?.role || "cafe_waiter")}</span>}
        title={selectedEmployee?.full_name || selectedId}
        description="Orders and payments."
        action={
          <Button variant="outline" onClick={() => setSelectedId("")}>
            <ArrowLeft />
            All waiters
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatsCard title="Orders taken" value={stats.created} />
        <StatsCard title="Orders paid" value={stats.served} variant="success" />
        <StatsCard title="Taken" value={formatETB(stats.revenue)} />
        <StatsCard title="Still to pay" value={formatETB(stats.pending)} variant="destructive" />
      </div>

      <DateFilterBar onChange={(r) => setRange(r)} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <WaiterQueueCard
          orders={visibleQueue}
          loading={loadingDetail}
          tableFilter={tableFilter}
          onTableFilterChange={setTableFilter}
          processing={processing}
          payAll={{
            count: payAllTasks.length,
            total: payAllTotal,
            busy: settlingAll,
            onClick: () => {
              setConfirmMethod("cash");
              setSettleAllOpen(true);
            },
          }}
          onPay={(order) => {
            setConfirmMethod("cash");
            setConfirmOrder(order);
          }}
          onCancel={setCancelTarget}
          onAddItems={setAddItemsTarget}
        />
        <WaiterOrderList orders={stats.rangeOrders} />
      </div>

      {/* Pay one order */}
      <Dialog open={!!confirmOrder} onOpenChange={(o) => !o && setConfirmOrder(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm payment</DialogTitle>
            <DialogDescription>
              {confirmOrder
                ? `Pay order #${confirmOrder.order_number ?? ""}${confirmOrder.table_number ? ` (Table ${confirmOrder.table_number})` : ""}.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {confirmOrder ? (
            <div className="space-y-4 py-1">
              <div className="flex items-center justify-between rounded-xl border bg-muted/30 px-4 py-3">
                <span className="text-sm font-semibold text-muted-foreground">Amount to pay</span>
                <span className="text-xl font-semibold text-foreground">{formatETB(confirmOrder.total_amount)}</span>
              </div>
              <PaymentMethodPicker value={confirmMethod} onChange={setConfirmMethod} />
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOrder(null)}>
              Cancel
            </Button>
            <Button onClick={doConfirm}>
              <CheckCircle2 />
              Confirm payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SettleManyDialog
        open={settleAllOpen}
        onClose={() => setSettleAllOpen(false)}
        title="Pay all waiting orders"
        description={
          <>
            {tn(payAllTasks.length, "Take payment for {n} order from {name}. You can't undo this.", "Take payment for {n} orders from {name}. You can't undo this.", {
                name: selectedEmployee?.full_name || t("this waiter"),
              })}
          </>
        }
        count={payAllTasks.length}
        total={payAllTotal}
        method={confirmMethod}
        onMethodChange={setConfirmMethod}
        busy={settlingAll}
        progress={settleProgress}
        onConfirm={doSettleAll}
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
        onSaved={refresh}
      />
    </div>
  );
}
