"use client";

import { useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { CircleCheckIcon, Loader2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar } from "@/components/debts/debts-ui";
import { moneyText, paidWhen } from "@/components/waiter-wallet/wallet-ui";
import { CashIn, cashierName, type CashRecord, type CashierCash } from "@/lib/cash-in";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

/** "22:05". */
export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** One cashier: the cash to take, a box for what was counted, "I received it". */
export function CashierCard({ row, onSaved }: { row: CashierCash; onSaved: () => void }) {
  const [amount, setAmount] = useState("");
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const name = cashierName(row.cashier_id, row.name);
  const value = amount.trim() === "" ? null : Number(amount);
  const diff = value == null ? 0 : Math.round((value - row.cash) * 100) / 100;

  async function save() {
    if (value == null) return;
    setSaving(true);
    try {
      const res = await CashIn.receive({ cashier_id: row.cashier_id, amount: value });
      toast.success(t("Saved: {amount} from {name}", { amount: formatETB(value), name }));
      if (res.all_done) toast.success("All cash is taken. Well done!");
      setAsking(false);
      setAmount("");
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="space-y-4 rounded-card bg-card p-5 shadow-sm">
      <div className="flex items-center gap-3">
        <Avatar id={row.cashier_id} name={name} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{name}</p>
          <p className="text-sm text-muted-foreground">
            {t("{n} cash payments", { n: row.payments })}
            {row.last_handover ? ` · ${t("last taken {time}", { time: paidWhen(row.last_handover) })}` : ""}
          </p>
        </div>
      </div>

      <div className="rounded-card bg-success/10 p-4">
        <p className="text-sm font-medium text-success">Cash to take</p>
        <p className="text-[32px] leading-tight font-semibold text-success tabular-nums">{formatETB(row.cash)}</p>
      </div>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (value != null) setAsking(true);
        }}>
        <label htmlFor={`got-${row.cashier_id}`} className="text-sm font-medium">
          Money you received
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Input
              id={`got-${row.cashier_id}`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(moneyText(e.target.value))}
              className="h-12 pr-14 text-xl font-semibold tabular-nums"
            />
            <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-sm font-medium text-muted-foreground">
              ETB
            </span>
          </div>
          <Button type="submit" className="h-12 px-6 text-base" disabled={value == null}>
            <CircleCheckIcon />
            I received it
          </Button>
        </div>
        {value != null && diff !== 0 && (
          <p className={cn("text-sm font-medium", diff < 0 ? "text-destructive" : "text-success")}>
            {diff < 0
              ? t("{amount} short", { amount: formatETB(-diff) })
              : t("{amount} more than the system", { amount: formatETB(diff) })}
          </p>
        )}
      </form>

      <Dialog open={asking} onOpenChange={(o) => !o && !saving && setAsking(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Did you receive {amount}?", { amount: formatETB(value ?? 0) })}</DialogTitle>
            <DialogDescription>{t("From {name}. This can't be changed later.", { name })}</DialogDescription>
          </DialogHeader>
          {diff !== 0 && (
            <p className={cn("rounded-card p-3 text-sm font-medium", diff < 0 ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success")}>
              {diff < 0
                ? t("{amount} short", { amount: formatETB(-diff) })
                : t("{amount} more than the system", { amount: formatETB(diff) })}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAsking(false)} disabled={saving}>
              No, go back
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="animate-spin" />}
              Yes, I received it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}

/** Cash already taken: who, how much, and any money short. */
export function ReceivedList({ rows, empty, showDay }: { rows: CashRecord[]; empty: string; showDay?: boolean }) {
  if (!rows.length) return <p className="rounded-card bg-muted/60 p-4 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.id} className="rounded-card bg-muted/50 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 truncate font-semibold">{cashierName(r.cashier_id, r.cashier_name)}</p>
            <p className="font-semibold tabular-nums">{formatETB(r.received)}</p>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm text-muted-foreground">
            <p>
              {showDay ? paidWhen(r.at) : clock(r.at)}
              {r.by_name ? ` · ${t("taken by {name}", { name: r.by_name })}` : ""}
            </p>
            <p className="tabular-nums">{t("System: {amount}", { amount: formatETB(r.system_cash) })}</p>
          </div>
          {r.difference !== 0 && (
            <p className={cn("mt-1 text-sm font-medium", r.difference < 0 ? "text-destructive" : "text-success")}>
              {r.difference < 0
                ? t("{amount} short", { amount: formatETB(-r.difference) })
                : t("{amount} more than the system", { amount: formatETB(r.difference) })}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
