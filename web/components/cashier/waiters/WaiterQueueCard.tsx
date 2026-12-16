"use client";
import { t } from "@/lib/i18n";
import { CheckCircle2, RefreshCw, XCircle } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatETB } from "@/lib/format";
import { canAddItems, canCancel, itemSubtotal, type QueueItem, type QueueOrder } from "@/lib/cashier/queue";

function SmallItemLines({ items }: { items: QueueItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1 rounded-lg border bg-muted/30 p-2 text-xs">
      {items.map((it, idx) => (
        <div key={it.id || idx} className="flex justify-between gap-2 text-muted-foreground">
          <span className="truncate">
            {parseInt(String(it.quantity), 10) || 1}x {it.menu_item_name || it.name || "Item"}
          </span>
          <span className="font-semibold text-foreground">{formatETB(itemSubtotal(it))}</span>
        </div>
      ))}
    </div>
  );
}

/** A waiter's orders still waiting for payment, with Pay / Cancel / Add items. */
export function WaiterQueueCard({
  orders,
  loading,
  tableFilter,
  onTableFilterChange,
  processing,
  payAll,
  onPay,
  onCancel,
  onAddItems,
}: {
  orders: QueueOrder[];
  loading: boolean;
  tableFilter: string;
  onTableFilterChange: (v: string) => void;
  processing: Set<string>;
  /** Shown when more than one order waits. */
  payAll: { count: number; total: number; busy: boolean; onClick: () => void };
  onPay: (order: QueueOrder) => void;
  onCancel: (order: QueueOrder) => void;
  onAddItems: (order: QueueOrder) => void;
}) {
  return (
    <Card className="flex flex-col overflow-hidden">
      <CardHeader className="pb-3 border-b">
        <CardTitle>Waiting for payment</CardTitle>
        <CardDescription>This waiter&apos;s served orders.</CardDescription>
        <CardAction>
          <Badge variant="default">
            {orders.length} {orders.length === 1 ? "order" : "orders"}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="pt-4 space-y-3">
        <SearchInput
          placeholder="Show one table"
          value={tableFilter}
          onChange={(e) => onTableFilterChange(e.target.value)}
          wrapperClassName="w-full sm:max-w-[12rem]"
        />

        {payAll.count > 1 ? (
          <Button
            size="sm"
            className="w-full h-10 bg-success hover:bg-success/90 text-success-foreground"
            disabled={payAll.busy}
            onClick={payAll.onClick}>
            {payAll.busy ? <RefreshCw className="animate-spin" /> : <CheckCircle2 />}
            Pay all {payAll.count} • {formatETB(payAll.total)}
          </Button>
        ) : null}

        {loading && orders.length === 0 ? (
          [...Array(3)].map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-card" />)
        ) : orders.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted-foreground">No orders waiting for payment</div>
        ) : (
          orders.map((order) => {
            const busy = processing.has(order.id);
            return (
              <div key={order.id} className="border rounded-card p-4 bg-muted/20 space-y-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">
                    #{order.order_number ?? "—"}
                    {order.table_number ? (
                      <span className="ml-2 font-medium text-muted-foreground">{t("Table {table_number}", { table_number: order.table_number })}</span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t("{amount} total", { amount: formatETB(order.total_amount) })}</p>
                </div>

                {canAddItems(order) && (
                  <Button size="sm" variant="outline" className="w-full h-8" onClick={() => onAddItems(order)}>
                    Add items
                  </Button>
                )}

                <SmallItemLines items={order.items ?? []} />
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    className="flex-1 h-9 bg-success hover:bg-success/90 text-success-foreground"
                    disabled={busy}
                    onClick={() => onPay(order)}>
                    {busy ? <RefreshCw className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                    Pay
                  </Button>
                  {canCancel(order) ? (
                    <Button size="sm" variant="outline" className="h-9" disabled={busy} onClick={() => onCancel(order)}>
                      <XCircle />
                      Cancel
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
