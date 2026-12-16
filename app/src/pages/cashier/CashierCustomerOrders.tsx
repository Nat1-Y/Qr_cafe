import { mySections } from '@/infrastructure/adapters/cashier-sections';
import { t } from "@/i18n";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from "@/i18n/toast";
import { CheckCircle2, ChefHat, Clock, QrCode, RefreshCw, WifiOff, XCircle } from '@/components/icons';
import api from '@/application';
import PageHeader from '@/components/layout/PageHeader';
import Segmented from '@/components/common/Segmented';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api as httpApi, isOnline } from '@/infrastructure/api/http-client';
import { orderSocket } from '@/infrastructure/realtime/order-socket';

// Customer orders: what guests ordered — and already paid for — from their
// phones with the café's QR code. A page of its own, apart from Waiters, and
// deliberately money-free: no prices, totals or payments; only what was
// ordered, for which table, and where it stands. Paid orders print on their
// own; nothing here needs accepting.

type Stage = 'sent' | 'in_kitchen' | 'served' | 'cancelled';
type View = 'active' | 'served' | 'cancelled' | 'all';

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
  items: Array<{ name: string; quantity: number; note: string | null }>;
}

interface Counts {
  active: number;
  served: number;
  cancelled: number;
  all: number;
}

const VIEW_LABELS: Record<View, string> = {
  active: 'Not served yet',
  served: 'Served',
  cancelled: 'Cancelled',
  all: 'All',
};

const STAGES: Record<Stage, { label: string; variant: 'warning' | 'info' | 'success' | 'destructive'; icon: React.ElementType }> = {
  sent: { label: 'Printing…', variant: 'warning', icon: Clock },
  in_kitchen: { label: 'In the kitchen', variant: 'info', icon: ChefHat },
  served: { label: 'Served', variant: 'success', icon: CheckCircle2 },
  cancelled: { label: 'Cancelled', variant: 'destructive', icon: XCircle },
};

const pad = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD for today (0) or yesterday (-1) on this computer. */
const dayIso = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const clock = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const normStatus = (s: unknown) => {
  const v = String(s ?? '').toLowerCase();
  if (['done', 'served', 'completed', 'complete', 'paid'].includes(v)) return 'done';
  if (['cancelled', 'canceled', 'deleted', 'voided', 'void', 'refunded'].includes(v)) return 'cancelled';
  return 'pending';
};

const countsOf = (list: CustomerOrder[]): Counts => ({
  active: list.filter((o) => o.status === 'pending').length,
  served: list.filter((o) => o.status === 'done').length,
  cancelled: list.filter((o) => o.status === 'cancelled').length,
  all: list.length,
});

const inView = (o: CustomerOrder, view: View) =>
  view === 'all' ||
  (view === 'active' && o.status === 'pending') ||
  (view === 'served' && o.status === 'done') ||
  (view === 'cancelled' && o.status === 'cancelled');

/**
 * Offline: the same list from this till's own copy of the orders (kept
 * current by the order socket and sync). Money fields are simply not read.
 */
async function loadLocal(offset: number): Promise<CustomerOrder[]> {
  const from = new Date();
  from.setDate(from.getDate() + offset);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setHours(23, 59, 59, 999);
  const resp: any = await api.orders.getAll({ date_from: from.toISOString(), date_to: to.toISOString() });
  const raw = resp?.data?.data?.orders ?? resp?.data?.orders ?? resp?.data?.data ?? [];
  return (Array.isArray(raw) ? raw : [])
    .filter((o: any) => o?.source === 'qr')
    .map((o: any): CustomerOrder => {
      const meta = (o.meta ?? {}) as Record<string, unknown>;
      const status = normStatus(o.status);
      const printedAt = typeof meta.printed_at === 'string' ? meta.printed_at : null;
      const printed = Boolean(printedAt) || Number(o.is_printed) === 1 || Number(meta.is_printed) === 1;
      return {
        id: String(o.id),
        order_number: o.order_number ?? null,
        table_number: o.table_number ?? null,
        table_label: typeof meta.qr_table_label === 'string' ? meta.qr_table_label : null,
        waiter_name: o.employee_name ?? null,
        customer_name: typeof meta.customer_name === 'string' ? meta.customer_name : null,
        status,
        stage: status === 'cancelled' ? 'cancelled' : status === 'done' ? 'served' : printed ? 'in_kitchen' : 'sent',
        printed,
        printed_at: printedAt,
        note: o.notes ?? null,
        created_at: o.created_at,
        items: (Array.isArray(o.items) ? o.items : []).map((it: any) => ({
          name: String(it.menu_item_name ?? it.name ?? 'Item'),
          quantity: Number(it.quantity ?? 0),
          note: it.note ?? it.notes ?? null,
        })),
      };
    })
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

const OrderCard: React.FC<{ order: CustomerOrder }> = ({ order }) => {
  const stage = STAGES[order.stage] ?? STAGES.sent;
  const Icon = stage.icon;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <p className="text-xl font-semibold leading-tight tracking-tight text-foreground tabular-nums">
            #{order.order_number ?? '—'}
            {order.table_number != null ? (
              <span className="font-medium text-muted-foreground">{" "}{t("· Table {table_number}", { table_number: order.table_number })}</span>
            ) : null}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {order.table_label ? `${order.table_label} · ` : ''}
            {clock(order.created_at)}
          </p>
        </div>
        <Badge variant={stage.variant} className="inline-flex shrink-0 items-center gap-1">
          <Icon className="size-3.5" />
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
          <span>{t("Waiter: {value}", { value: order.waiter_name ?? 'No waiter assigned' })}</span>
          {order.customer_name ? <span>{t("Guest: {customer_name}", { customer_name: order.customer_name })}</span> : null}
          {order.printed_at ? <span>{t("Printed {clock}", { clock: clock(order.printed_at) })}</span> : null}
        </div>
      </div>
    </Card>
  );
};

const CashierCustomerOrders: React.FC = () => {
  const [view, setView] = useState<View>('active');
  const [day, setDay] = useState<'today' | 'yesterday'>('today');
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (spinner: boolean) => {
      if (spinner) setRefreshing(true);
      const offset = day === 'today' ? 0 : -1;
      try {
        if (await mySections()) {
          // The server can't tell who is at the till, so a section cashier's
          // list comes from the till's own copy: only their items.
          const mine = await loadLocal(offset);
          setOrders(mine);
          setCounts(countsOf(mine));
          setOffline(!isOnline());
          return;
        }
        if (!isOnline()) throw new Error('offline');
        const res = await httpApi.get('/orders/customer-orders', { params: { view: 'all', date: dayIso(offset) } });
        const data = res?.data?.data ?? {};
        const all: CustomerOrder[] = Array.isArray(data.orders) ? data.orders : [];
        setOrders(all);
        setCounts(data.counts ?? countsOf(all));
        setOffline(false);
      } catch {
        // No connection: show this till's own copy instead.
        try {
          const local = await loadLocal(offset);
          setOrders(local);
          setCounts(countsOf(local));
          setOffline(true);
        } catch {
          if (spinner) toast.error("Couldn't load customer orders. Please try again.");
        }
      } finally {
        setLoading(false);
        if (spinner) setRefreshing(false);
      }
    },
    [day],
  );

  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  useEffect(() => {
    void loadRef.current(false);
  }, [day]);

  // New orders and status changes arrive on the order socket; poll as a fallback.
  useEffect(() => {
    const reload = (order: any) => {
      if (!order || order.source === 'qr') void loadRef.current(false);
    };
    const offNew = orderSocket.subscribeNewOrder((o: any) => reload(o));
    const offUpdated = orderSocket.subscribeOrderUpdated((o: any) => reload(o));
    const id = window.setInterval(() => void loadRef.current(false), 15_000);
    return () => {
      offNew();
      offUpdated();
      window.clearInterval(id);
    };
  }, []);

  const shown = orders.filter((o) => inView(o, view));

  return (
    <div className="space-y-6 p-4 md:p-8">
      <PageHeader
        title="Customer orders"
        description="Orders guests sent from their phones with the café's QR code. They're paid before they arrive and print on their own."
        actions={
          <Button variant="outline" onClick={() => void load(true)} disabled={refreshing}>
            <RefreshCw className={refreshing ? 'animate-spin' : undefined} /> Refresh
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          aria-label="Which orders"
          value={view}
          onChange={setView}
          options={(Object.keys(VIEW_LABELS) as View[]).map((v) => ({
            value: v,
            label: (
              <>
                {VIEW_LABELS[v]}
                {counts ? <span className="ml-1.5 tabular-nums opacity-70">{counts[v]}</span> : null}
              </>
            ),
          }))}
        />
        <Segmented
          aria-label="Day"
          value={day}
          onChange={setDay}
          options={[
            { value: 'today', label: 'Today' },
            { value: 'yesterday', label: 'Yesterday' },
          ]}
        />
      </div>

      {offline ? (
        <p className="flex items-center gap-2 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">
          <WifiOff className="size-4 shrink-0" />
          No connection: showing the orders this till already has. New ones appear when it&rsquo;s back online.
        </p>
      ) : null}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-48 w-full rounded-xl" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 px-6 py-14 text-center">
          <QrCode className="size-8 text-muted-foreground" />
          <p className="font-medium text-foreground">
            {view === 'active' ? 'No customer orders waiting' : 'No customer orders here'}
          </p>
          <p className="text-sm text-muted-foreground">New orders from guests&rsquo; phones show up here straight away.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((o) => (
            <OrderCard key={o.id} order={o} />
          ))}
        </div>
      )}
    </div>
  );
};

export default CashierCustomerOrders;
