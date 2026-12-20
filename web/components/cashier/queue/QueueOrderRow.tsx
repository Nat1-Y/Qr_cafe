"use client";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status-badge";
import { QrOrderBadges } from "@/components/staff/QrStaffAlerts";
import { formatETB } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  canAddItems,
  canCancel,
  itemsForDept,
  prettyDept,
  timeAgo,
  type QueueOrder,
  type SettleTask,
} from "@/lib/cashier/queue";
import { ItemLines } from "./ItemLines";

/** One order waiting for payment on the Till: a simple card with one big button. */
export function QueueOrderRow({
  order,
  bySection,
  deptLabels,
  processing,
  selected,
  onConfirm,
  onAddItems,
  onCancel,
  onAcceptQr,
}: {
  order: QueueOrder;
  /** The cashier takes money for some sections only. */
  bySection: boolean;
  deptLabels: Record<string, string>;
  /** Keys of payments/cancels in progress. */
  processing: Set<string>;
  selected: boolean;
  onConfirm: (task: SettleTask) => void;
  onAddItems: (order: QueueOrder) => void;
  onCancel: (order: QueueOrder) => void;
  onAcceptQr: (order: QueueOrder) => void;
}) {
  const dues = order.department_dues ?? [];
  const cancelling = processing.has(`cancel:${order.id}`);
  const title = order.table_number != null ? `Table ${order.table_number}` : `#${order.order_number ?? "—"}`;
  const meta = [
    order.table_number != null ? `#${order.order_number ?? "—"}` : null,
    order.employee_name || (order.source === "qr" ? "QR order" : null),
    timeAgo(order.created_at),
  ]
    .filter(Boolean)
    .join(" · ");

  const smallActions = (
    <div className="flex flex-wrap items-center gap-1">
      {canAddItems(order) ? (
        <Button size="sm" variant="ghost" onClick={() => onAddItems(order)}>
          Add items
        </Button>
      ) : null}
      {canCancel(order) ? (
        <Button
          size="sm"
          variant="ghost"
          className="text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
          disabled={cancelling}
          onClick={() => onCancel(order)}>
          Cancel order
        </Button>
      ) : null}
    </div>
  );

  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-card bg-card p-5 shadow-soft ring-2 transition-shadow",
        selected ? "ring-primary" : "ring-transparent",
      )}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg leading-tight font-semibold text-foreground">{title}</p>
          <p className="mt-0.5 text-meta text-muted-foreground">{meta}</p>
          <QrOrderBadges order={order} onAccept={() => onAcceptQr(order)} />
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xl leading-tight font-semibold text-foreground">{formatETB(order.total_amount)}</p>
          {order.already_paid ? (
            <p className="text-meta text-muted-foreground">
              {t("{amount} already paid", { amount: formatETB(order.already_paid) })}
            </p>
          ) : null}
        </div>
      </div>

      {bySection ? (
        dues.length === 0 ? (
          <p className="text-meta text-muted-foreground">Nothing to pay for your section.</p>
        ) : (
          dues.map((due) => {
            const busy = processing.has(`${order.id}:${due.department}`);
            return (
              <div key={due.department} className="space-y-2 rounded-2xl bg-muted/50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {prettyDept(due.department, deptLabels)}
                  </span>
                  {due.settled ? (
                    <StatusBadge kind="payment" status="paid" />
                  ) : (
                    <span className="text-sm font-semibold text-foreground">{formatETB(due.subtotal)}</span>
                  )}
                </div>
                <ItemLines items={itemsForDept(order.items, due.department)} />
                {!due.settled ? (
                  <Button
                    size="lg"
                    className="w-full"
                    disabled={busy}
                    onClick={() => onConfirm({ kind: "department", order, due })}>
                    {busy ? "Saving…" : "Take payment"}
                  </Button>
                ) : null}
              </div>
            );
          })
        )
      ) : (
        <>
          <ItemLines items={order.items ?? []} />
          <Button
            size="lg"
            className="w-full"
            disabled={processing.has(order.id)}
            onClick={() => onConfirm({ kind: "whole", order })}>
            {processing.has(order.id) ? "Saving…" : "Take payment"}
          </Button>
        </>
      )}

      {smallActions}
    </li>
  );
}
