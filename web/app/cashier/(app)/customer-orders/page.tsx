"use client";

import { t } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";
import { ArrowLeft, CheckCircle2, ChefHatIcon, Clock, QrCode, RefreshCw, XCircle } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { cashierServices } from "@/lib/cashier/api";
import { getDeviceToken } from "@/lib/cashier/device";
import { friendlyError } from "@/lib/errors";
import { timeAgo, useQrStaffFeed } from "@/lib/staff/qr-live";
import { cn } from "@/lib/utils";

// Customer orders: what guests ordered (and already paid for) from their
// phones by scanning the café's QR code. Its own page, apart from the
// Waiters pages, and deliberately money-free: no prices, totals or payments —
// only what was ordered, for which table, and where it stands.

type Stage = "sent" | "in_kitchen" | "served" | "cancelled";
type View = "active" | "served" | "cancelled" | "all";

interface CustomerOrder {
  id: string;
  order_number: number | null;
  table_number: number | null;
  table_label: string | null;
  waiter_name: string | null;
  customer_name: string | null;
  status: string;
  stage: Stage;
  printed: boolean;
  printed_at: string | null;
  note: string | null;
  created_at: string;
  item_count: number;
  items: Array<{ name: string; quantity: number; note: string | null }>;
}

interface CustomerOrdersData {
  date: string;
  counts: { active: number; served: number; cancelled: number; all: number };
  orders: CustomerOrder[];
}

const VIEWS: Array<{ id: View; label: string; count: keyof CustomerOrdersData["counts"] }> = [
  { id: "active", label: "Not served yet", count: "active" },
  { id: "served", label: "Served", count: "served" },
  { id: "cancelled", label: "Cancelled", count: "cancelled" },
  { id: "all", label: "All", count: "all" },
];

const STAGES: Record<Stage, { label: string; variant: "warning" | "info" | "success" | "destructive"; icon: typeof Clock }> = {
  sent: { label: "Printing…", variant: "warning", icon: Clock },
  in_kitchen: { label: "In the kitchen", variant: "info", icon: ChefHatIcon },
  served: { label: "Served", variant: "success", icon: CheckCircle2 },
  cancelled: { label: "Cancelled", variant: "destructive", icon: XCircle },
};

/** YYYY-MM-DD for today / yesterday on this device. */
function dayIso(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function clock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function OrderCard({ order }: { order: CustomerOrder }) {
  const stage = STAGES[order.stage] ?? STAGES.sent;
  const StageIcon = stage.icon;
  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <p className="text-xl leading-tight font-semibold tracking-tight text-foreground tabular-nums">
            #{order.order_number ?? "—"}
            {order.table_number != null ? (
              <span className="font-medium text-muted-foreground">{" "}{t("· Table {table_number}", { table_number: order.table_number })}</span>
            ) : null}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {order.table_label ? `${order.table_label} · ` : ""}
            {clock(order.created_at)} ({timeAgo(order.created_at)})
          </p>
        </div>
        <Badge variant={stage.variant} className="shrink-0">
          <StageIcon className="size-3.5" />
          {stage.label}
        </Badge>
      </div>

      <div className="space-y-3 px-5 py-4">
        <ul className="space-y-1.5">
          {order.items.map((it, i) => (
            <li key={`${it.name}-${i}`} className="text-[0.9375rem] text-foreground">
              <span className="mr-1.5 font-semibold tabular-nums">{it.quantity}×</span>
              {it.name}
              {it.note ? <span className="block pl-7 text-sm text-muted-foreground">“{it.note}”</span> : null}
            </li>
          ))}
        </ul>
        {order.note ? (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm text-foreground">
            <span className="font-medium">Note:</span> {order.note}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>{t("Waiter: {value}", { value: order.waiter_name ?? "No waiter assigned" })}</span>
          {order.customer_name ? <span>{t("Guest: {customer_name}", { customer_name: order.customer_name })}</span> : null}
          {order.printed_at ? <span>{t("Printed {clock}", { clock: clock(order.printed_at) })}</span> : null}
        </div>
      </div>
    </Card>
  );
}

export default function CustomerOrdersPage() {
  const [view, setView] = useState<View>("active");
  const [day, setDay] = useState<0 | -1>(0);
  const [data, setData] = useState<CustomerOrdersData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const staffAuth = useMemo(() => ({ deviceToken: getDeviceToken() }), []);

  const load = useCallback(
    async (spinner: boolean) => {
      if (spinner) setRefreshing(true);
      try {
        const res = await cashierServices.orders.getCustomerOrders(view, dayIso(day));
        setData((res.data as { data: CustomerOrdersData }).data);
      } catch (e) {
        if (spinner) toast.error(friendlyError(e, "Couldn't load customer orders. Please try again."));
      } finally {
        setLoading(false);
        if (spinner) setRefreshing(false);
      }
    },
    [view, day],
  );

  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  // First load, and again whenever the tab or day changes.
  useEffect(() => {
    const id = window.setTimeout(() => void loadRef.current(false), 0);
    return () => window.clearTimeout(id);
  }, [view, day]);

  // Status changes (printed, served) arrive by polling; new orders instantly.
  useEffect(() => {
    const id = window.setInterval(() => void loadRef.current(false), 10_000);
    return () => window.clearInterval(id);
  }, []);
  const onNewOrder = useCallback((o: { order_number?: number | null; table_number?: number | null }) => {
    toast.success(`New customer order #${o.order_number ?? ""}${o.table_number != null ? ` · Table ${o.table_number}` : ""}`);
    void loadRef.current(false);
  }, []);
  useQrStaffFeed(staffAuth, onNewOrder);

  const counts = data?.counts;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      <PageHeader
        title="Customer orders"
        description="Orders guests sent from their phones with the café's QR code. They're paid before they arrive and print on their own."
        action={
          <>
            <Button variant="outline" onClick={() => void load(true)} disabled={refreshing}>
              <RefreshCw className={refreshing ? "animate-spin" : undefined} />
              Refresh
            </Button>
            <Button variant="outline" asChild>
              <Link href="/cashier">
                <ArrowLeft />
                Till
              </Link>
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div
          role="tablist"
          aria-label="Which orders"
          className="inline-flex h-10 flex-wrap items-center gap-0.5 rounded-full border border-border bg-card p-1">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={view === v.id}
              onClick={() => setView(v.id)}
              className={cn(
                "h-8 rounded-full px-4 text-sm font-semibold",
                view === v.id ? "bg-highlight text-highlight-foreground" : "text-muted-foreground hover:text-foreground",
              )}>
              {v.label}
              {counts ? <span className="ml-1.5 tabular-nums opacity-70">{counts[v.count]}</span> : null}
            </button>
          ))}
        </div>
        <div
          role="tablist"
          aria-label="Day"
          className="inline-flex h-10 items-center gap-0.5 rounded-full border border-border bg-card p-1">
          {([0, -1] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={day === d}
              onClick={() => setDay(d)}
              className={cn(
                "h-8 rounded-full px-4 text-sm font-semibold",
                day === d ? "bg-highlight text-highlight-foreground" : "text-muted-foreground hover:text-foreground",
              )}>
              {d === 0 ? "Today" : "Yesterday"}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-48 w-full rounded-card" />
          ))}
        </div>
      ) : !data || data.orders.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 px-6 py-14 text-center">
          <QrCode className="size-8 text-muted-foreground" />
          <p className="font-medium text-foreground">
            {view === "active" ? "No customer orders waiting" : "No customer orders here"}
          </p>
          <p className="text-sm text-muted-foreground">New orders from guests&rsquo; phones show up here straight away.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.orders.map((o) => (
            <OrderCard key={o.id} order={o} />
          ))}
        </div>
      )}
    </div>
  );
}
