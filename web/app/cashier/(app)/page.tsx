"use client";
import { getLang, switchLang } from "@/lib/i18n";
import { tn } from "@/lib/i18n";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/i18n/toast";
import { Building2, EllipsisVerticalIcon, Eye, EyeOff, LogOut, QrCode, UserCog, Users, X } from "@/components/icons";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  sectionKey,
  settleKey,
  settleTotal,
  type QueueOrder,
  type SettleTask,
} from "@/lib/cashier/queue";
import { cancelOrder, paymentsResultMessage, takePayment, takePayments } from "@/lib/cashier/settle";
import { useCancelPinRequired, useDeptLabels } from "@/components/cashier/queue/hooks";
import { QueueOrderRow } from "@/components/cashier/queue/QueueOrderRow";
import { ChargeBody } from "@/components/cashier/queue/ChargeBody";
import { CancelOrderDialog } from "@/components/cashier/queue/CancelOrderDialog";
import { SettleManyDialog } from "@/components/cashier/queue/SettleManyDialog";
import { NotificationBell } from "@/components/notify/notification-bell";
import { getCashierToken } from "@/lib/cashier/auth";

const POLL_MS = 7000;

export default function CashierQueuePage() {
  const router = useRouter();
  const { user, logout, setSections } = useCashierAuth();

  const departments = user?.departments ?? [];
  const isAttached = departments.length > 0;
  const departmentsKey = useMemo(() => departments.join(","), [departments]);

  const deptLabels = useDeptLabels();
  const cancelPinRequired = useCancelPinRequired();

  const [orders, setOrders] = useState<QueueOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState<Set<string>>(new Set());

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

  // Hide the money numbers (kept on this device).
  const [showNumbers, setShowNumbers] = useState(true);
  useEffect(() => {
    try {
      setShowNumbers(localStorage.getItem("cashier_numbers_visible") !== "false");
    } catch {
      /* ignore */
    }
  }, []);
  const toggleNumbers = () =>
    setShowNumbers((prev) => {
      try {
        localStorage.setItem("cashier_numbers_visible", String(!prev));
      } catch {
        /* ignore */
      }
      return !prev;
    });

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
      try {
        const res: any = await cashierServices.orders.getCashierQueue(
          departmentsKey ? departmentsKey.split(",") : [],
        );
        const payload = res?.data ?? res;
        const list = payload?.data?.orders ?? payload?.orders ?? [];
        setOrders(Array.isArray(list) ? list : []);
        // The owner may have changed this cashier's sections since they signed in.
        const mine = payload?.data?.my_sections ?? payload?.my_sections;
        if (Array.isArray(mine)) setSections(mine);
      } catch (err: any) {
        if (showSpinner) toast.error(friendlyError(err, "Couldn't load orders. Please try again."));
      } finally {
        setLoading(false);
      }
    },
    [departmentsKey, setSections],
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
    const day = localDay(0);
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
        const dept = sectionKey(p?.meta?.department);
        return p?.meta?.scope === "department" && departments.includes(dept);
      });
      setPayments(filtered);
    } catch {
      setPayments([]);
    }
  }, [isAttached, departments]);

  const paymentsRef = useRef(loadPayments);
  paymentsRef.current = loadPayments;
  useEffect(() => {
    paymentsRef.current();
    const t = setInterval(() => paymentsRef.current(), POLL_MS * 2);
    return () => clearInterval(t);
  }, [departmentsKey]);

  // ── Derived stats ──────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const paid = payments.filter((p) => String(p?.status || "").toLowerCase() === "paid");
    const revenue = paid.reduce((s, p) => s + (Number(p?.amount) || 0), 0);
    const pending = settleTotal(buildSettleTasks(orders, isAttached));
    return { count: paid.length, revenue, pending };
  }, [payments, orders, isAttached]);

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

  const firstName = String(user?.full_name || user?.username || "").trim().split(/\s+/)[0];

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
      {/* Top: hello, two numbers, and a More menu for the other pages */}
      <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-title">
            Hello{firstName ? `, ${firstName}` : ""}
          </h1>
          {isAttached ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {departments.map((d) => (
                <Badge key={d} variant="default">
                  {prettyDept(d, deptLabels)}
                </Badge>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Figure label="To pay" value={showNumbers ? formatETB(stats.pending) : HIDDEN} />
          <Figure label="Money in today" value={showNumbers ? formatETB(stats.revenue) : HIDDEN} />
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleNumbers}
            aria-label={showNumbers ? "Hide numbers" : "Show numbers"}
            title={showNumbers ? "Hide numbers" : "Show numbers"}>
            {showNumbers ? <EyeOff /> : <Eye />}
          </Button>
          <NotificationBell bearer={getCashierToken()} canOpenLinks={false} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <EllipsisVerticalIcon />
                More
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem asChild>
                <Link href="/cashier/employees">
                  <Users />
                  Waiters
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/cashier/customer-orders">
                  <QrCode />
                  Customer orders
                </Link>
              </DropdownMenuItem>
              {/* Company orders are whole orders, so not for a section cashier. */}
              {isAttached ? null : (
                <DropdownMenuItem asChild>
                  <Link href="/cashier/organizations">
                    <Building2 />
                    Company accounts
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild>
                <Link href="/cashier/profile">
                  <UserCog />
                  My profile
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem data-no-translate onSelect={() => switchLang(getLang() === "am" ? "en" : "am")}>
                {getLang() === "am" ? "English" : "አማርኛ"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onLogout}>
                <LogOut />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Guest requests from QR tables; new QR orders chime and refresh the queue */}
      <QrStaffAlerts auth={staffAuth} onNewQrOrder={() => loadRef.current(false)} />

      {/* Orders to pay (left) and the payment panel (right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <section className="space-y-4" aria-label="To pay">
          <div className="flex items-center gap-2">
            <h2 className="text-section text-foreground">To pay</h2>
            <span className="rounded-full bg-highlight px-2.5 py-0.5 text-eyebrow text-highlight-foreground">
              {orders.length}
            </span>
          </div>

          {tableSummaries.length > 1 ? (
            <div role="tablist" aria-label="Tables" className="flex flex-wrap gap-2">
              <TableChip active={selectedTable == null} onClick={() => setSelectedTable(null)}>
                All tables
              </TableChip>
              {tableSummaries.map((t) => (
                <TableChip
                  key={t.table_number}
                  active={selectedTable === t.table_number}
                  onClick={() => setSelectedTable(selectedTable === t.table_number ? null : t.table_number)}>
                  Table {t.table_number}
                  <span className="opacity-70">· {t.count}</span>
                </TableChip>
              ))}
            </div>
          ) : null}

          {selectedTable != null ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-primary p-5 text-primary-foreground shadow-soft">
              <div>
                <p className="text-lg font-semibold">Table {selectedTable}</p>
                <p className="text-meta opacity-85">
                  {tn(
                    filteredOrders.length,
                    isAttached ? "{n} order · {amount} to pay for your section" : "{n} order · {amount} to pay",
                    isAttached ? "{n} orders · {amount} to pay for your section" : "{n} orders · {amount} to pay",
                    { amount: formatETB(tableSettleTotal) },
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-primary-foreground hover:bg-white/15"
                  onClick={() => setSelectedTable(null)}
                  aria-label="Show all tables">
                  <X />
                </Button>
                <Button
                  className="bg-white text-primary shadow-none hover:bg-white/90"
                  disabled={tableSettleTasks.length === 0 || settlingTable}
                  onClick={() => {
                    setConfirmMethod("cash");
                    setSettleTableOpen(true);
                  }}>
                  Pay all for Table {selectedTable}
                </Button>
              </div>
            </div>
          ) : null}

          {loading ? (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {[...Array(4)].map((_, i) => (
                <Skeleton key={i} className="h-44 w-full rounded-card" />
              ))}
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="rounded-card bg-card px-6 py-14 text-center shadow-soft">
              <p className="text-section text-foreground">Nothing to pay</p>
              <p className="mt-1 text-sm text-muted-foreground">New orders show up here by themselves.</p>
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-4 xl:grid-cols-2">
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
        </section>

        {/* Payment panel: docked on wide screens */}
        <div className="hidden lg:sticky lg:top-6 lg:block">
          <div className="rounded-card bg-card shadow-soft">
            {confirmTarget ? (
              <>
                <div className="flex items-start justify-between gap-3 px-5 pt-5">
                  <div className="min-w-0">
                    <h2 className="truncate text-section text-foreground">{confirmTitle}</h2>
                    <p className="text-meta text-muted-foreground">{confirmHint}</p>
                  </div>
                  <Button variant="ghost" size="icon-sm" onClick={() => setConfirmTarget(null)} aria-label="Close">
                    <X />
                  </Button>
                </div>
                <div className="space-y-5 p-5">
                  {chargeBody}
                  <Button size="charge" className="w-full" onClick={doConfirm} disabled={confirmBusy}>
                    {confirmKey && processing.has(confirmKey) ? "Saving…" : "Confirm payment"}
                  </Button>
                </div>
              </>
            ) : (
              <div className="px-6 py-10 text-center">
                <p className="font-semibold text-foreground">Take a payment</p>
                <p className="mt-1 text-sm text-muted-foreground">Tap an order on the left.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Confirm payment modal (narrow screens) */}
      <Dialog open={!!confirmTarget && !isWide} onOpenChange={(o) => !o && setConfirmTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-[22px] leading-tight">{confirmTitle}</DialogTitle>
            <DialogDescription>{confirmHint}</DialogDescription>
          </DialogHeader>
          {chargeBody}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmTarget(null)}>
              Cancel
            </Button>
            <Button onClick={doConfirm} disabled={confirmBusy}>
              Confirm payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SettleManyDialog
        open={settleTableOpen}
        onClose={() => setSettleTableOpen(false)}
        eyebrow="Pay all"
        title={`Table ${selectedTable}`}
        description={
          <>
            {tn(
                tableSettleTasks.length,
                isAttached ? "{n} payment for your section will be saved. You can't undo this." : "{n} payment will be saved. You can't undo this.",
                isAttached ? "{n} payments for your section will be saved. You can't undo this." : "{n} payments will be saved. You can't undo this.",
              )}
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

const HIDDEN = "••••••";

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-card px-4 py-2 shadow-soft">
      <p className="text-meta text-muted-foreground">{label}</p>
      <p className="text-lg leading-tight font-semibold text-foreground">{value}</p>
    </div>
  );
}

function TableChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={
        active
          ? "inline-flex h-9 items-center gap-1 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-glow"
          : "inline-flex h-9 items-center gap-1 rounded-full bg-card px-4 text-sm font-semibold text-foreground shadow-soft hover:text-primary"
      }>
      {children}
    </button>
  );
}
