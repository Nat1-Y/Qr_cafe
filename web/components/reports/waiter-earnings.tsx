"use client";

import { t, tn } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/i18n/toast";
import {
  ChevronRight,
  Coins,
  PhoneIcon,
  ReceiptTextIcon,
  RefreshCw,
  SendIcon,
  StarIcon,
  UsersIcon,
  Wallet,
} from "@/components/icons";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { PageHeader } from "@/components/page-header";
import { DateFilterBar, todayIso, type DateRange } from "@/components/date-filter-bar";
import { Orders, Users } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { getItemSubtotal } from "@/lib/reports";
import { isAllAccessRole } from "@/lib/permissions";
import { roleLabel } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { apiFetch } from "@/lib/api";

// ─── Types ──────────────────────────────────────────────────────────────────

type OrderState = "paid" | "unpaid" | "cancelled";

type WaiterOrder = {
  id: string;
  number: string;
  time: Date | null;
  table: string | null;
  fromQr: boolean;
  itemCount: number;
  itemsText: string;
  total: number;
  state: OrderState;
};

type SoldItem = { name: string; qty: number; money: number };

// Bank receipt money for one waiter (only when the owner turned on
// "Waiters send bank receipts"): cash to get, verified receipts sent, left.
type ReceiptMoney = { id: string; name: string; cash: number; sent: number; left: number };
type AccountTotal = { method: string; account: string; name: string; label: string; amount: number };

type WaiterRow = {
  id: string;
  name: string;
  role: string | null;
  phone: string | null;
  username: string | null;
  active: boolean;
  orders: WaiterOrder[];
  items: SoldItem[];
  orderCount: number; // not counting cancelled
  itemCount: number; // not counting cancelled
  totalOrdered: number; // paid + not paid yet
  paid: number; // money brought in
  unpaid: number;
  cancelledCount: number;
};

// ─── Helpers ────────────────────────────────────────────────────────────────

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();

const isWaiterRole = (role: unknown) => lower(role).includes("waiter");

const personName = (u: any) =>
  [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim() ||
  u?.name ||
  u?.username ||
  "No name";

const orderState = (o: any): OrderState => {
  const st = lower(o?.status);
  if (st === "cancelled" || st === "voided" || st === "void") return "cancelled";
  if (lower(o?.payment_status) === "paid" || st === "paid" || st === "completed") return "paid";
  return "unpaid";
};

const orderTotal = (o: any, items: any[]) => {
  const t = Number.parseFloat(o?.total_amount);
  if (Number.isFinite(t)) return t;
  return items.reduce((sum, it) => sum + getItemSubtotal(it), 0);
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

const timeText = (d: Date | null) =>
  d
    ? d.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

const STATE_BADGE: Record<OrderState, { label: string; variant: "success" | "warning" | "muted" }> = {
  paid: { label: "Paid", variant: "success" },
  unpaid: { label: "Not paid yet", variant: "warning" },
  cancelled: { label: "Cancelled", variant: "muted" },
};

// Build one row per waiter from the orders in the chosen dates. Orders placed
// by the owner from the back office are not a waiter's work, so they are left
// out. Active waiters with no orders still show, with zeros.
function buildWaiterRows(orders: any[], staff: any[]): WaiterRow[] {
  const staffById = new Map<string, any>();
  for (const u of staff) if (u?.id) staffById.set(String(u.id), u);

  const rows = new Map<string, WaiterRow>();
  const itemMaps = new Map<string, Map<string, SoldItem>>();

  const ensure = (id: string, fallbackName: string | null, fallbackRole: string | null) => {
    let row = rows.get(id);
    if (row) return row;
    const u = staffById.get(id);
    row = {
      id,
      name: u ? personName(u) : fallbackName || "Old staff member",
      role: u?.role ?? fallbackRole ?? null,
      phone: u?.phone || null,
      username: u?.username || null,
      active: u ? u.is_active !== false : false,
      orders: [],
      items: [],
      orderCount: 0,
      itemCount: 0,
      totalOrdered: 0,
      paid: 0,
      unpaid: 0,
      cancelledCount: 0,
    };
    rows.set(id, row);
    itemMaps.set(id, new Map());
    return row;
  };

  for (const o of orders) {
    const id = o?.employee_id ? String(o.employee_id) : "";
    if (!id) continue;
    const role = staffById.get(id)?.role ?? o?.employee_role ?? null;
    if (isAllAccessRole(role)) continue;

    const row = ensure(id, o?.employee_name ?? null, o?.employee_role ?? null);
    const items: any[] = Array.isArray(o?.items) ? o.items : [];
    const state = orderState(o);
    const total = round2(orderTotal(o, items));
    const itemCount = items.reduce((s, it) => s + (Number.parseInt(it?.quantity, 10) || 0), 0);
    const created = o?.created_at ? new Date(o.created_at) : null;

    row.orders.push({
      id: String(o?.id ?? ""),
      number: o?.order_number != null ? `#${o.order_number}` : `#${String(o?.id ?? "").slice(0, 6)}`,
      time: created && !Number.isNaN(created.getTime()) ? created : null,
      table: o?.table_number != null ? String(o.table_number) : null,
      fromQr: o?.source === "qr" || o?.order_source === "qr",
      itemCount,
      itemsText: items
        .map((it) => `${Number.parseInt(it?.quantity, 10) || 0} × ${it?.menu_item_name || it?.name || "Item"}`)
        .join(", "),
      total,
      state,
    });

    if (state === "cancelled") {
      row.cancelledCount += 1;
      continue;
    }

    row.orderCount += 1;
    row.itemCount += itemCount;
    row.totalOrdered += total;
    if (state === "paid") row.paid += total;
    else row.unpaid += total;

    const itemMap = itemMaps.get(id)!;
    for (const it of items) {
      const name = String(it?.menu_item_name || it?.name || "").trim() || "Item";
      const prev = itemMap.get(name) ?? { name, qty: 0, money: 0 };
      prev.qty += Number.parseInt(it?.quantity, 10) || 0;
      prev.money += getItemSubtotal(it);
      itemMap.set(name, prev);
    }
  }

  // Active waiters who took no orders in these dates still appear.
  for (const u of staff) {
    if (!u?.id || u.is_active === false || !isWaiterRole(u.role)) continue;
    ensure(String(u.id), null, null);
  }

  return Array.from(rows.values())
    .map((r) => ({
      ...r,
      totalOrdered: round2(r.totalOrdered),
      paid: round2(r.paid),
      unpaid: round2(r.unpaid),
      orders: r.orders.sort((a, b) => (b.time?.getTime() ?? 0) - (a.time?.getTime() ?? 0)),
      items: Array.from(itemMaps.get(r.id)!.values())
        .map((i) => ({ ...i, money: round2(i.money) }))
        .sort((a, b) => b.money - a.money || b.qty - a.qty),
    }))
    .sort((a, b) => b.paid - a.paid || b.totalOrdered - a.totalOrdered || a.name.localeCompare(b.name));
}

// ─── Small pieces ───────────────────────────────────────────────────────────

function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-center justify-between gap-3 pt-6">
        <div className="min-w-0">
          <p className="text-muted-foreground text-xs font-semibold">{label}</p>
          <p className="truncate text-lg font-semibold sm:text-2xl">{value}</p>
          <p className="text-muted-foreground text-xs">{hint}</p>
        </div>
        <Icon className={`hidden size-7 shrink-0 sm:block ${tone}`} />
      </CardContent>
    </Card>
  );
}

function Avatar({ name, big = false }: { name: string; big?: boolean }) {
  return (
    <div
      className={`bg-primary/10 text-primary flex shrink-0 items-center justify-center rounded-full font-semibold ${
        big ? "size-14 text-lg" : "size-11 text-sm"
      }`}>
      {initials(name)}
    </div>
  );
}

function Number2({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-muted-foreground text-[11px] font-semibold">{label}</p>
      <p className={`truncate text-sm font-semibold sm:text-base ${tone}`}>{value}</p>
    </div>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────

/**
 * Waiter earnings: each waiter's orders, sales and money still to pay, and
 * every order they took (open now, then before). When the owner turned on
 * "Waiters send bank receipts" (Settings › Order rules), each waiter also
 * shows the money to get, receipts sent and amount left.
 */
export function WaiterEarnings({ receipts = false }: { receipts?: boolean }) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [orders, setOrders] = useState<any[]>([]);
  const [staff, setStaff] = useState<any[]>([]);
  const [dateRange, setDateRange] = useState<DateRange>(() => ({ from: todayIso(), to: todayIso() }));
  const [viewingLabel, setViewingLabel] = useState("Today");
  const [openId, setOpenId] = useState<string | null>(null);
  const [receiptMoney, setReceiptMoney] = useState<Map<string, ReceiptMoney>>(() => new Map());
  const [receiptTotal, setReceiptTotal] = useState<ReceiptMoney | null>(null);
  // Café accounts for the open waiter, tagged with the waiter + dates they belong to.
  const [accountsFor, setAccountsFor] = useState<{ key: string; list: AccountTotal[] } | null>(null);

  const fetchReceipts = async (range: DateRange) => {
    if (!receipts) return;
    const from = range.from || todayIso();
    const to = range.to || from;
    try {
      const res = await apiFetch<{ data: { waiters: ReceiptMoney[]; all: ReceiptMoney } }>(
        `/receipt-checks/waiters?from=${from}&to=${to}`,
      );
      setReceiptMoney(new Map((res.data?.waiters ?? []).map((w) => [String(w.id), w])));
      setReceiptTotal(res.data?.all ?? null);
    } catch {
      // The orders still show; only the receipt numbers are missing.
      setReceiptMoney(new Map());
      setReceiptTotal(null);
    }
  };

  const fetchData = async (range: DateRange) => {
    const receiptsLoad = fetchReceipts(range);
    const [ord, users] = await Promise.all([
      // Company-account orders are paid later on their own account, so they
      // are not counted as a waiter's money here.
      Orders.list({
        exclude_organization: "1",
        date_from: range.from,
        date_to: range.to,
      }),
      Users.list().catch(() => []),
    ]);
    setOrders(Array.isArray(ord) ? ord : []);
    setStaff(Array.isArray(users) ? users : []);
    await receiptsLoad;
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        await fetchData(dateRange);
      } catch (e: any) {
        if (alive) toast.error(friendlyError(e, "Couldn't load waiter earnings. Please try again."));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateRange.from, dateRange.to]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchData(dateRange);
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't refresh. Please try again."));
    } finally {
      setRefreshing(false);
    }
  };

  const waiters = useMemo(() => buildWaiterRows(orders, staff), [orders, staff]);

  const totals = useMemo(() => {
    let paid = 0;
    let unpaid = 0;
    let orderCount = 0;
    let working = 0;
    for (const w of waiters) {
      paid += w.paid;
      unpaid += w.unpaid;
      orderCount += w.orderCount;
      if (w.orderCount > 0) working += 1;
    }
    return { paid: round2(paid), unpaid: round2(unpaid), orderCount, working };
  }, [waiters]);

  const topId = waiters[0] && waiters[0].paid > 0 ? waiters[0].id : null;
  const open = waiters.find((w) => w.id === openId) ?? null;
  const openReceipt = open ? receiptMoney.get(open.id) ?? null : null;
  // In the waiter's details: orders still open first, then the ones from before.
  const openNow = open ? open.orders.filter((o) => o.state === "unpaid") : [];
  const before = open ? open.orders.filter((o) => o.state !== "unpaid") : [];

  // Café accounts the waiter's receipts went to (only with bank receipts on).
  const accountsKey = `${openId}|${dateRange.from}|${dateRange.to}`;
  const accounts = accountsFor?.key === accountsKey ? accountsFor.list : null;
  useEffect(() => {
    if (!receipts || !openId) return;
    let live = true;
    const key = `${openId}|${dateRange.from}|${dateRange.to}`;
    const from = dateRange.from || todayIso();
    const to = dateRange.to || from;
    apiFetch<{ data: { accounts?: AccountTotal[] } }>(`/receipt-checks/waiters/${openId}?from=${from}&to=${to}`)
      .then((r) => live && setAccountsFor({ key, list: r.data?.accounts ?? [] }))
      .catch(() => live && setAccountsFor({ key, list: [] }));
    return () => {
      live = false;
    };
  }, [receipts, openId, dateRange.from, dateRange.to]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Waiter earnings"
        description="See how much each waiter sold. Tap a waiter to see every order."
        action={
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing || loading}>
            <RefreshCw className={`mr-2 size-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      <Card>
        <CardContent className="pt-6">
          <DateFilterBar
            onChange={(range, meta) => {
              setDateRange(range);
              setViewingLabel(meta.label);
            }}
          />
        </CardContent>
      </Card>

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24 w-full rounded-card" />
            ))}
          </div>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-card" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatTile
              label="Money brought in"
              value={formatETB(totals.paid)}
              hint="Paid orders, all waiters"
              icon={Wallet}
              tone="text-success"
            />
            <StatTile
              label="Not paid yet"
              value={formatETB(totals.unpaid)}
              hint="Orders still open"
              icon={Coins}
              tone="text-warning"
            />
            <StatTile
              label="Orders taken"
              value={totals.orderCount.toLocaleString()}
              hint="Cancelled orders not counted"
              icon={ReceiptTextIcon}
              tone="text-primary"
            />
            {receipts ? (
              <StatTile
                label="Left to send"
                value={receiptTotal ? formatETB(receiptTotal.left) : "—"}
                hint="Bank receipts, all waiters"
                icon={SendIcon}
                tone="text-warning"
              />
            ) : (
              <StatTile
                label="Waiters who worked"
                value={totals.working.toLocaleString()}
                hint={viewingLabel}
                icon={UsersIcon}
                tone="text-primary"
              />
            )}
          </div>

          <div className="space-y-3">
            <h2 className="text-lg font-medium">Each waiter</h2>

            {waiters.length === 0 ? (
              <Card>
                <CardContent className="text-muted-foreground py-12 text-center text-sm">
                  No waiter orders for these dates. Try other dates.
                </CardContent>
              </Card>
            ) : (
              waiters.map((w, idx) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setOpenId(w.id)}
                  className="bg-card shadow-soft hover:shadow-glow focus-visible:ring-ring block w-full rounded-card p-4 text-left transition-shadow focus-visible:ring-2 focus-visible:outline-none sm:p-5">
                  <div className="flex flex-col gap-4 md:flex-row md:items-center">
                    <div className="flex min-w-0 items-center gap-3 md:w-72 md:shrink-0">
                      <span className="text-muted-foreground w-6 text-center text-sm font-semibold">
                        {idx + 1}
                      </span>
                      <Avatar name={w.name} />
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 truncate font-semibold">
                          <span className="truncate">{w.name}</span>
                          {w.id === topId && (
                            <Badge variant="success" className="shrink-0 gap-1">
                              <StarIcon className="size-3" /> Top
                            </Badge>
                          )}
                        </p>
                        <p className="text-muted-foreground truncate text-xs">
                          {roleLabel(w.role)}
                          {w.phone ? ` · ${w.phone}` : ""}
                          {!w.active ? " · Not working here now" : ""}
                        </p>
                      </div>
                    </div>

                    <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
                      <Number2 label="Orders" value={w.orderCount.toLocaleString()} />
                      {receipts ? (
                        <Number2
                          label="Left to send"
                          value={formatETB(receiptMoney.get(w.id)?.left ?? 0)}
                          tone={(receiptMoney.get(w.id)?.left ?? 0) > 0 ? "text-warning" : "text-muted-foreground"}
                        />
                      ) : (
                        <Number2 label="Items" value={w.itemCount.toLocaleString()} />
                      )}
                      <Number2 label="Money brought in" value={formatETB(w.paid)} tone="text-success" />
                      <Number2
                        label="Not paid yet"
                        value={formatETB(w.unpaid)}
                        tone={w.unpaid > 0 ? "text-warning" : "text-muted-foreground"}
                      />
                    </div>

                    <span className="text-primary hidden items-center gap-1 text-sm font-medium md:flex">
                      See details <ChevronRight className="size-4" />
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </>
      )}

      <Sheet open={!!open} onOpenChange={(v) => !v && setOpenId(null)}>
        <SheetContent side="right" className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
          {open && (
            <div className="space-y-6 pb-8">
              <SheetHeader>
                <div className="flex items-center gap-3">
                  <Avatar name={open.name} big />
                  <div className="min-w-0">
                    <SheetTitle className="truncate text-xl">{open.name}</SheetTitle>
                    <SheetDescription>{viewingLabel}</SheetDescription>
                  </div>
                </div>
              </SheetHeader>

              <div className="space-y-6 px-4">
                {/* Waiter details */}
                <div className="bg-muted/50 grid grid-cols-2 gap-3 rounded-2xl p-4 text-sm">
                  <Number2 label="Job" value={roleLabel(open.role)} />
                  <Number2 label="Status" value={open.active ? "Working here" : "Not working here now"} />
                  <div className="min-w-0">
                    <p className="text-muted-foreground text-[11px] font-semibold">Phone</p>
                    {open.phone ? (
                      <a href={`tel:${open.phone}`} className="text-primary flex items-center gap-1 font-semibold">
                        <PhoneIcon className="size-4" /> {open.phone}
                      </a>
                    ) : (
                      <p className="text-muted-foreground font-semibold">—</p>
                    )}
                  </div>
                  <Number2 label="Sign-in name" value={open.username || "—"} />
                </div>

                {/* Money */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-success-soft rounded-2xl p-4">
                    <p className="text-success text-xs font-semibold">Money brought in</p>
                    <p className="text-success text-2xl font-semibold">{formatETB(open.paid)}</p>
                  </div>
                  <div className="bg-warning-soft rounded-2xl p-4">
                    <p className="text-warning text-xs font-semibold">Not paid yet</p>
                    <p className="text-warning text-2xl font-semibold">{formatETB(open.unpaid)}</p>
                  </div>
                  <div className="bg-muted/50 rounded-2xl p-4">
                    <p className="text-muted-foreground text-xs font-semibold">Orders</p>
                    <p className="text-2xl font-semibold">{open.orderCount}</p>
                  </div>
                  <div className="bg-muted/50 rounded-2xl p-4">
                    <p className="text-muted-foreground text-xs font-semibold">Items</p>
                    <p className="text-2xl font-semibold">{open.itemCount}</p>
                  </div>
                </div>
                {open.cancelledCount > 0 && (
                  <p className="text-muted-foreground text-xs">
                    {tn(open.cancelledCount, "{n} cancelled order is not counted in the money.", "{n} cancelled orders are not counted in the money.")}
                  </p>
                )}

                {/* Bank receipts (only when waiters send receipts) */}
                {receipts && (
                  <section className="space-y-2">
                    <h3 className="font-medium">Bank receipts</h3>
                    <div className="bg-card shadow-soft grid grid-cols-3 gap-3 rounded-2xl p-4">
                      <Number2 label="Money to get" value={formatETB(openReceipt?.cash ?? 0)} tone="text-success" />
                      <Number2 label="Verified sent" value={formatETB(openReceipt?.sent ?? 0)} />
                      <Number2
                        label="Left to send"
                        value={formatETB(openReceipt?.left ?? 0)}
                        tone={(openReceipt?.left ?? 0) > 0 ? "text-warning" : "text-muted-foreground"}
                      />
                    </div>
                    {accounts && accounts.length > 0 && (
                      <div className="bg-card shadow-soft divide-border/60 divide-y rounded-2xl">
                        {accounts.map((a) => (
                          <div key={`${a.method}:${a.account || a.label}`} className="flex items-center px-4 py-2.5 text-sm">
                            <span className="min-w-0 flex-1 truncate font-medium" data-no-translate>
                              {a.label}
                            </span>
                            <span className="w-28 text-right font-semibold">{formatETB(a.amount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* What they sold */}
                <section className="space-y-2">
                  <h3 className="font-medium">What they sold</h3>
                  {open.items.length === 0 ? (
                    <p className="text-muted-foreground text-sm">Nothing sold in these dates.</p>
                  ) : (
                    <div className="bg-card shadow-soft divide-border/60 divide-y rounded-2xl">
                      <div className="text-muted-foreground flex px-4 py-2 text-[11px] font-semibold">
                        <span className="flex-1">Item</span>
                        <span className="w-16 text-right">How many</span>
                        <span className="w-28 text-right">Money</span>
                      </div>
                      {open.items.map((it) => (
                        <div key={it.name} className="flex items-center px-4 py-2.5 text-sm">
                          <span className="min-w-0 flex-1 truncate font-medium">{it.name}</span>
                          <span className="w-16 text-right font-semibold">{it.qty}</span>
                          <span className="w-28 text-right font-semibold">{formatETB(it.money)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Their orders: open now, then before */}
                {open.orders.length === 0 ? (
                  <section className="space-y-2">
                    <h3 className="font-medium">Their orders</h3>
                    <p className="text-muted-foreground text-sm">No orders in these dates.</p>
                  </section>
                ) : (
                  <>
                    <OrderList title={t("Open now ({n})", { n: openNow.length })} orders={openNow} empty="No open orders now." />
                    <OrderList title={t("Before ({n})", { n: before.length })} orders={before} empty="No orders from before." />
                  </>
                )}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function OrderList({ title, orders, empty }: { title: string; orders: WaiterOrder[]; empty: string }) {
  return (
    <section className="space-y-2">
      <h3 className="font-medium">{title}</h3>
      {orders.length === 0 ? (
        <p className="text-muted-foreground text-sm">{empty}</p>
      ) : (
        <div className="space-y-2">
          {orders.map((o) => {
            const badge = STATE_BADGE[o.state];
            return (
              <div key={o.id} className={`bg-card shadow-soft rounded-2xl p-4 text-sm ${o.state === "cancelled" ? "opacity-60" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">
                    Order {o.number}
                    <span className="text-muted-foreground ml-2 text-xs font-normal">
                      {timeText(o.time)}
                      {o.table ? ` · Table ${o.table}` : ""}
                      {o.fromQr ? " · From guest QR" : ""}
                    </span>
                  </p>
                  <Badge variant={badge.variant} className="shrink-0">
                    {badge.label}
                  </Badge>
                </div>
                <p className="text-muted-foreground mt-1.5 line-clamp-3 text-xs">{o.itemsText || "No items"}</p>
                <p className={`mt-2 text-right font-semibold ${o.state === "cancelled" ? "line-through" : ""}`}>
                  {formatETB(o.total)}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
