import { t as tx, tn } from "@/i18n";
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ReceiptText, RefreshCw, X } from "@/components/icons";
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn, formatOrderNumber, getOrderCreator } from '@/lib/utils';
import { QrOrderBadges } from '@/components/qr/QrOrderBits';
import { tones } from '@/lib/tones';

interface TableSummary {
  table_number: string;
  count: number;
  total: number;
}

interface OrdersForPaymentPanelProps {
  orders: any[];
  loading: boolean;
  expandedPaymentIds: Set<string>;
  loadingOrderIds: Set<string>;
  processingOrderIds: Set<string>;
  isBlockingPaymentUi: boolean;
  businessUnit: string;
  selectedMenuItemId: string;
  tableNumberFilter: string;
  setTableNumberFilter: (val: string) => void;
  tableSummaries: TableSummary[];
  visibleOrdersTotal: number;
  onOpenSettleTable: () => void;
  settlingBatch: boolean;
  formatCurrency: (val: any) => string;
  getOrderSubtotalForUnitAndMenuItem: (order: any, unit: string, itemId: string) => number;
  getOrderUnitBreakdown: (order: any, unit: string | null) => any;
  getItemSubtotalBirr: (item: any) => number;
  toggleRecentPaymentDetails: (payment: any) => void;
  onConfirmPayment: (order: any) => void;
  currentUserId?: string | number | null;
  currentUserRole?: string | null;
  /** The order open in the charge panel, highlighted in the list. */
  selectedOrderId?: string | number | null;
}

// Items can be added to an open order or a served ("done") one, which
// reopens it — mirrors the desktop OrderManagement page / web portals.
const ADDABLE_STATUSES = new Set(['pending', 'done']);

export const OrdersForPaymentPanel: React.FC<OrdersForPaymentPanelProps> = ({
  orders,
  loading,
  processingOrderIds,
  isBlockingPaymentUi,
  businessUnit,
  selectedMenuItemId,
  tableNumberFilter,
  setTableNumberFilter,
  tableSummaries,
  visibleOrdersTotal,
  onOpenSettleTable,
  settlingBatch,
  formatCurrency,
  getOrderSubtotalForUnitAndMenuItem,
  getOrderUnitBreakdown,
  getItemSubtotalBirr,
  onConfirmPayment,
  currentUserId,
  currentUserRole,
  selectedOrderId,
}) => {
  const navigate = useNavigate();

  // Only the order's creator may add items — except cashiers (and all-access
  // roles), who manage the whole payment queue and in practice are looking at
  // orders a *waiter* created. Mirrors the backend's own exemption. In
  // practice this component only ever renders for the "cashier" role (see
  // App.tsx's DashboardRouter), so isOwnershipExempt is always true here —
  // kept explicit for consistency with the other surfaces' gating.
  const isOwnershipExempt = ['cashier', 'super_admin', 'owner', 'business_admin'].includes(
    String(currentUserRole || '').toLowerCase(),
  );
  const canAddItems = (order: any) => {
    if (!ADDABLE_STATUSES.has(String(order?.status || '').toLowerCase())) return false;
    // Backend rejects item additions to a paid order (order.service.ts
    // assertCanModifyOrderItems) — this list is normally unpaid-only, but a
    // stale order object (a payment that landed elsewhere hasn't refreshed
    // this device's copy yet) can still slip through, so check it too.
    if (String(order?.payment_status || '').toLowerCase() === 'paid') return false;
    if (isOwnershipExempt) return true;
    const creatorId = order?.created_by_id ?? order?.waiter_id ?? order?.employee_id;
    return (
      creatorId != null &&
      currentUserId != null &&
      String(creatorId) === String(currentUserId)
    );
  };

  // "Add Items" navigates to the cashier's full order-creation screen
  // pre-loaded with this order + its original waiter, skipping the usual
  // waiter-selection step (the order already has a definite waiter).
  const goAddItems = (order: any) => {
    const waiter = {
      id: order.waiter_id ?? order.employee_id,
      full_name: order.waiter_name || order.employee_name,
      name: order.waiter_name || order.employee_name,
    };
    navigate('/dashboard/cashier/create-order', { state: { waiter, existingOrder: order } });
  };
  if (loading) {
    return (
      <section className="space-y-4">
        <Skeleton className="h-7 w-56" />
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-44 w-full rounded-card" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4" aria-label="Waiting for payment">
      <div className="flex items-center gap-2">
        <h2 className="text-section text-foreground">To pay</h2>
        <span className="rounded-full bg-highlight px-2.5 py-0.5 text-eyebrow text-highlight-foreground">
          {orders.length}
        </span>
      </div>

      {/* One chip per table that has orders waiting */}
      {tableSummaries.length > 1 && (
        <div role="tablist" aria-label="Tables" className="flex flex-wrap gap-2">
          <TableChip active={!tableNumberFilter} onClick={() => setTableNumberFilter('')}>
            All tables
          </TableChip>
          {tableSummaries.map((t) => (
            <TableChip
              key={t.table_number}
              active={tableNumberFilter === t.table_number}
              onClick={() => setTableNumberFilter(tableNumberFilter === t.table_number ? '' : t.table_number)}
            >
              Table {t.table_number}
              <span className="opacity-70">· {t.count}</span>
            </TableChip>
          ))}
        </div>
      )}

      {/* Totals for the selected table */}
      {tableNumberFilter && (
        <div className={cn('flex flex-wrap items-center justify-between gap-4 rounded-card p-5 text-white shadow-soft', tones.sky.bold)}>
          <div>
            <p className="text-lg font-semibold">{tx("Table {n}", { n: tableNumberFilter })}</p>
            <p className="text-meta text-white/85">
              {tn(orders.length, "{n} order", "{n} orders")} · {tx("{amount} to pay", { amount: formatCurrency(visibleOrdersTotal) })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-white hover:bg-white/15"
              onClick={() => setTableNumberFilter('')}
              aria-label="Show all tables"
            >
              <X />
            </Button>
            <Button
              className="bg-white text-[#0b72d0] shadow-none hover:bg-white/90"
              disabled={orders.length === 0 || settlingBatch}
              onClick={onOpenSettleTable}
            >
              {settlingBatch ? <RefreshCw className="animate-spin" /> : null}
              {tx("Pay all for Table {n}", { n: tableNumberFilter })}
            </Button>
          </div>
        </div>
      )}

      {orders.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-14 text-center shadow-soft">
          <span className={cn('breath grid size-16 place-items-center rounded-3xl', tones.mint.tile, tones.mint.ink)}>
            <ReceiptText className="size-8" />
          </span>
          <p className="text-section text-foreground">Nothing waiting</p>
          <p className="text-sm text-muted-foreground">New orders show up here by themselves.</p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {orders.map((order: any) => {
            const unitSubtotal = getOrderSubtotalForUnitAndMenuItem(order, businessUnit, selectedMenuItemId);
            const full = parseFloat(order.total_amount) || 0;
            const showFull = businessUnit !== 'all' && Number.isFinite(full) && Math.abs(full - unitSubtotal) > 0.01;

            const unit = businessUnit === 'all' ? null : businessUnit;
            const breakdown = getOrderUnitBreakdown(order, unit);
            const itemsRaw = Array.isArray(breakdown?.items) ? breakdown.items : [];
            const targetMenuItemId = selectedMenuItemId !== 'all' ? selectedMenuItemId : null;
            const items = targetMenuItemId !== null
              ? itemsRaw.filter((it: any) => it?.menu_item_id === targetMenuItemId)
              : itemsRaw;
            const summary = items
              .map((it: any) => `${parseInt(it.quantity, 10) || 1} × ${it.menu_item_name || it.name || 'Item'}`)
              .join(', ');

            const creator = getOrderCreator(order);
            const staff = order.waiter_name || order.employee_name;
            const isSelected = selectedOrderId != null && String(selectedOrderId) === String(order.id);
            const isProcessingThis = processingOrderIds.has(order.id);

            return (
              <li
                key={order.id}
                className={cn(
                  'flex flex-col gap-3 rounded-card bg-card p-5 shadow-soft ring-2 transition-[box-shadow,transform] duration-200',
                  isSelected ? 'ring-primary' : 'ring-transparent',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-lg font-semibold leading-tight text-foreground">
                      {order.table_number ? `Table ${order.table_number}` : formatOrderNumber(order)}
                    </p>
                    <p className="mt-0.5 text-meta text-muted-foreground">
                      {[order.table_number ? formatOrderNumber(order) : null, staff || creator?.name, new Date(order.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <QrOrderBadges order={order} />
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xl font-semibold leading-tight text-foreground">{formatCurrency(unitSubtotal)}</p>
                    {showFull && <p className="text-meta text-muted-foreground">of {formatCurrency(full)}</p>}
                    {order.already_paid > 0 && (
                      <p className="text-meta text-muted-foreground">
                        {tx("{amount} already paid", { amount: formatCurrency(order.already_paid) })}
                      </p>
                    )}
                  </div>
                </div>

                {summary && <p className="line-clamp-2 text-sm text-foreground/80">{summary}</p>}

                <div className="mt-auto flex items-center gap-2">
                  <Button
                    size="lg"
                    className="flex-1"
                    variant={isSelected ? 'default' : 'soft'}
                    disabled={isBlockingPaymentUi || isProcessingThis}
                    onClick={() => onConfirmPayment(order)}
                  >
                    {isProcessingThis ? 'Saving…' : 'Take payment'}
                  </Button>
                  {canAddItems(order) && (
                    <Button
                      size="lg"
                      variant="ghost"
                      disabled={isBlockingPaymentUi}
                      onClick={() => goAddItems(order)}
                    >
                      Add items
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

const TableChip: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({
  active,
  onClick,
  children,
}) => (
  <button
    type="button"
    role="tab"
    aria-selected={active}
    onClick={onClick}
    className={cn(
      'inline-flex h-9 items-center gap-1 rounded-full px-4 text-sm font-semibold transition-colors',
      'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring',
      active ? 'bg-primary text-primary-foreground shadow-glow' : 'bg-card text-foreground shadow-soft hover:text-primary',
    )}
  >
    {children}
  </button>
);
