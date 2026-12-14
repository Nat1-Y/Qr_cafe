"use client";
import { t } from "@/lib/i18n";
import { useState } from "react";
import { toast } from "@/lib/i18n/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { checkCancelPin } from "@/lib/cashier/settle";
import type { QueueOrder } from "@/lib/cashier/queue";
import { friendlyError } from "@/lib/errors";

/**
 * "Cancel order?" with the manager PIN when the branch needs one. Checks the
 * PIN, then closes and hands the order to `onConfirm`, which does the cancel.
 */
export function CancelOrderDialog({
  order,
  pinRequired,
  onClose,
  onConfirm,
}: {
  order: QueueOrder | null;
  pinRequired: boolean;
  onClose: () => void;
  onConfirm: (order: QueueOrder) => void;
}) {
  const [pin, setPin] = useState("");
  const [checking, setChecking] = useState(false);

  const close = () => {
    setPin("");
    onClose();
  };

  const submit = async () => {
    if (!order || checking) return;
    if (pinRequired) {
      if (!pin.trim()) {
        toast.error("Enter the manager PIN for cancelling.");
        return;
      }
      setChecking(true);
      try {
        if (!(await checkCancelPin(pin.trim()))) {
          toast.error("Wrong manager PIN. Please try again.");
          return;
        }
      } catch (err) {
        toast.error(friendlyError(err, "Couldn't check the PIN. Please try again."));
        return;
      } finally {
        setChecking(false);
      }
    }
    close();
    onConfirm(order);
  };

  return (
    <Dialog open={!!order} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancel order</DialogTitle>
          <DialogDescription>
            {order?.table_number != null
            ? t("Cancel order #{number} (Table {table})? The order will be cancelled. You can't undo this.", { number: order?.order_number ?? "", table: order.table_number })
            : t("Cancel order #{number}? The order will be cancelled. You can't undo this.", { number: order?.order_number ?? "" })}
          </DialogDescription>
        </DialogHeader>
        {pinRequired ? (
          <div className="space-y-1.5 py-1">
            <Label htmlFor="cancel-pwd">Manager PIN for cancelling</Label>
            <Input
              id="cancel-pwd"
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Enter manager PIN"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") void submit();
              }}
            />
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Keep order
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={checking}>
            {checking ? "Checking…" : "Cancel order"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
