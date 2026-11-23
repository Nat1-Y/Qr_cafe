"use client";
import type { ReactNode } from "react";
import { RefreshCw } from "@/components/icons";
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
import { PaymentMethodPicker } from "./PaymentMethodPicker";

/** "Confirm all": take several payments with one payment method. */
export function SettleManyDialog({
  open,
  onClose,
  eyebrow,
  title,
  description,
  count,
  total,
  method,
  onMethodChange,
  busy,
  progress,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  eyebrow?: string;
  title: ReactNode;
  description: ReactNode;
  count: number;
  total: number;
  method: string;
  onMethodChange: (m: string) => void;
  busy: boolean;
  progress: { done: number; total: number } | null;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}>
      <DialogContent>
        <DialogHeader>
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <DialogTitle className="text-[22px] leading-tight">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          <div className="flex items-baseline justify-between border-b border-dashed border-border pb-4">
            <span className="text-base font-semibold text-foreground">Total</span>
            <span className="text-kpi text-foreground">{formatETB(total)}</span>
          </div>
          <PaymentMethodPicker
            value={method}
            onChange={onMethodChange}
            disabled={busy}
            hint="Used for all of these payments."
          />
          {progress ? (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <RefreshCw className="size-3.5 animate-spin" />
              Paying {progress.done} of {progress.total}…
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={onConfirm} disabled={busy || count === 0}>
            {busy ? <RefreshCw className="animate-spin" /> : null}
            {busy ? "Paying…" : `Confirm ${count} ${count === 1 ? "payment" : "payments"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
