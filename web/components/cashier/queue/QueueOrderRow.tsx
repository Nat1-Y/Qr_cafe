"use client";
import { Clock } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status-badge";
import { QrOrderBadges } from "@/components/staff/QrStaffAlerts";
import { formatETB } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  canAddItems,
  itemsForDept,
  prettyDept,
  timeAgo,
  type QueueOrder,
  type SettleTask,
} from "@/lib/cashier/queue";
import { ItemLines } from "./ItemLines";

/** One order waiting for payment on the Till. */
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
  const addItems = canAddItems(order) ? (
    <Button size="sm" variant="ghost" onClick={() => onAddItems(order)}>
      Add items
    </Button>
  ) : null;

  return (
    <li
      className={cn(
        "space-y-3 px-5 py-4 transition-colors hover:bg-row-hover",
        selected && "bg-highlight/40 hover:bg-highlight/40",
      )}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-foreground">
            #{order.order_number ?? "—"}
            {order.table_number != null ? ` · Table ${order.table_number}` : ""}
          </p>
          <QrOrderBadges order={order} onAccept={() => onAcceptQr(order)} />
          <p className="mt-0.5 flex flex-wrap items-center gap-1 text-meta text-muted-foreground">
            {order.source === "qr"
              ? `${order.employee_name ? `Waiter: ${order.employee_name}` : "No waiter"} · ordered by QR`
              : order.employee_name || "Waiter"}
            <span aria-hidden>·</span>
            <Clock className="size-3" />
            {timeAgo(order.created_at)}
          </p>
        </div>
        <span className="shrink-0 font-semibold text-foreground">{formatETB(order.total_amount)}</span>
      </div>

      {bySection ? (
        <>
          {dues.length === 0 ? (
            <p className="text-meta text-muted-foreground">Nothing to pay for your section.</p>
          ) : (
            dues.map((due) => {
              const busy = processing.has(`${order.id}:${due.department}`);
              return (
                <div key={due.department} className="space-y-2 border-l-2 border-border pl-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">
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
                    <Button size="sm" disabled={busy} onClick={() => onConfirm({ kind: "department", order, due })}>
                      {busy ? "Confirming…" : "Confirm"}
                    </Button>
                  ) : null}
                </div>
              );
            })
          )}
          <div className="flex flex-wrap gap-2">
            {addItems}
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive hover:bg-destructive-soft hover:text-destructive"
              disabled={cancelling}
              onClick={() => onCancel(order)}>
              Cancel order
            </Button>
          </div>
        </>
      ) : (
        <>
          <ItemLines items={order.items ?? []} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive hover:bg-destructive-soft hover:text-destructive"
              disabled={cancelling}
              onClick={() => onCancel(order)}>
              Cancel
            </Button>
            {addItems}
            <Button
              size="sm"
              disabled={processing.has(order.id)}
              onClick={() => onConfirm({ kind: "whole", order })}>
              {processing.has(order.id) ? "Confirming…" : "Confirm"}
            </Button>
          </div>
        </>
      )}
    </li>
  );
}
