"use client";
import { useRef, useState } from "react";
import { t, tn } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { CheckCircle2, RefreshCw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatETB } from "@/lib/format";
import { buildSettleTasks, confirmableOrders, settleTotal, type QueueOrder } from "@/lib/cashier/queue";
import { takeAllPayments } from "@/lib/cashier/settle";
import { useConfirmAllOn } from "./hooks";
import { PaymentMethodPicker } from "./PaymentMethodPicker";

/**
 * "Confirm all": every order on the cashier's screen is paid the same way.
 * Shown only when the owner turned it on (Order rules).
 */
export function ConfirmAll({
  orders,
  bySection,
  title,
  userId,
  onStart,
  onDone,
}: {
  /** The orders on the screen now. */
  orders: QueueOrder[];
  /** The cashier takes money for some sections only. */
  bySection: boolean;
  /** Whose orders: "Table 4", a waiter's name, "All tables". */
  title: string;
  userId?: string;
  onStart?: () => void;
  onDone: () => void;
}) {
  const on = useConfirmAllOn();
  // The orders and title from when the window opened. Orders that come in
  // after that are not taken: the cashier has not seen them.
  const [opened, setOpened] = useState<{ ids: Set<string>; title: string } | null>(null);
  // The orders being paid now, kept still while the list behind gets shorter.
  const [paying, setPaying] = useState<QueueOrder[] | null>(null);
  const [done, setDone] = useState(0);
  const [method, setMethod] = useState("cash");
  const runningRef = useRef(false);

  const ready = confirmableOrders(orders);
  const picked = paying ?? (opened ? ready.filter((o) => opened.ids.has(o.id)) : []);
  const total = settleTotal(buildSettleTasks(picked, bySection));
  const busy = paying !== null;

  const confirm = async () => {
    if (runningRef.current || picked.length === 0) return;
    runningRef.current = true;
    setDone(0);
    setPaying(picked);
    onStart?.();
    const { paid, failed } = await takeAllPayments(picked, bySection, method, userId, setDone);
    runningRef.current = false;
    setPaying(null);
    setOpened(null);
    if (failed === 0) toast.success(tn(paid, "{n} order paid", "{n} orders paid"));
    else if (paid === 0) toast.error("Couldn't take the payments. Please try again.");
    else toast.warning(t("{paid} paid, {failed} not paid. Please try those again.", { paid, failed }));
    onDone();
  };

  return (
    <>
      {on && ready.length > 1 ? (
        <Button
          onClick={() => {
            setMethod("cash");
            setOpened({ ids: new Set(ready.map((o) => o.id)), title });
          }}>
          <CheckCircle2 />
          Confirm all
        </Button>
      ) : null}

      <Dialog open={opened !== null} onOpenChange={(o) => !o && !busy && setOpened(null)}>
        <DialogContent>
          <DialogHeader>
            <p className="eyebrow">Confirm all</p>
            <DialogTitle className="text-[22px] leading-tight">{opened?.title}</DialogTitle>
            <DialogDescription>
              {tn(
                picked.length,
                "{n} order will be marked paid. You can't undo this.",
                "{n} orders will be marked paid. You can't undo this.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            <div className="flex items-baseline justify-between border-b border-dashed border-border pb-4">
              <span className="text-base font-semibold text-foreground">Total</span>
              <span className="text-kpi text-foreground">{formatETB(total)}</span>
            </div>
            <PaymentMethodPicker
              value={method}
              onChange={setMethod}
              disabled={busy}
              hint="Used for all of these payments."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpened(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void confirm()} disabled={busy || picked.length === 0}>
              {busy ? <RefreshCw className="animate-spin" /> : null}
              {busy
                ? t("Paying {done} of {total}…", { done: Math.min(done + 1, picked.length), total: picked.length })
                : tn(picked.length, "Confirm {n} order", "Confirm {n} orders")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
