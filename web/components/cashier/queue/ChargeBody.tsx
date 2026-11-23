"use client";
import { formatETB } from "@/lib/format";
import { itemsForDept, settleAmount, type SettleTask } from "@/lib/cashier/queue";
import { ItemLines } from "./ItemLines";
import { PaymentMethodPicker } from "./PaymentMethodPicker";

/** Receipt-style body of the payment being taken: lines, total, "Paid with". */
export function ChargeBody({
  task,
  method,
  onMethodChange,
}: {
  task: SettleTask;
  method: string;
  onMethodChange: (m: string) => void;
}) {
  const items =
    task.kind === "department" ? itemsForDept(task.order.items, task.due.department) : task.order.items ?? [];
  return (
    <div className="space-y-5">
      <ItemLines items={items} />
      <div className="flex items-baseline justify-between border-t border-dashed border-border pt-4">
        <span className="text-base font-semibold text-foreground">Total</span>
        <span className="text-kpi text-foreground">{formatETB(settleAmount(task))}</span>
      </div>
      <PaymentMethodPicker value={method} onChange={onMethodChange} />
    </div>
  );
}
