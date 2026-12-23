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
import {
  CashIn,
  cashierName,
  type CashRecord,
  type CashierCash,
  type ControlExpense,
  type ExpenseEdit,
} from "@/lib/cash-in";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

/** "22:05". */
export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "100 short" / "100 more than the system" for received − system. */
function cashDiffText(diff: number) {
  return diff < 0
    ? t("{amount} short", { amount: formatETB(-diff) })
    : t("{amount} more than the system", { amount: formatETB(diff) });
}

/** "Bono is 100 less than the system" / "… more than the system" for bono − system. */
function bonoDiffText(diff: number) {
  return diff < 0
    ? t("Bono is {amount} less than the system", { amount: formatETB(-diff) })
    : t("Bono is {amount} more than the system", { amount: formatETB(diff) });
}

/** A big money box with "ETB" at the end. */
function MoneyBox({
  id,
  label,
  hint,
  value,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <div className="relative">
        <Input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={value}
          onChange={(e) => onChange(moneyText(e.target.value))}
          className="h-12 pr-14 text-xl font-semibold tabular-nums"
        />
        <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-sm font-medium text-muted-foreground">
          ETB
        </span>
      </div>
    </div>
  );
}

/**
 * One cashier: a box for the bono amount, a box for the cash counted, then
 * "I received it". The control person does not see the system's cash here
 * (row.cash is null for him); he sees it in the answer after saving.
 */
export function CashierCard({ row, onSaved }: { row: CashierCash; onSaved: (record: CashRecord) => void }) {
  const [bono, setBono] = useState("");
  const [amount, setAmount] = useState("");
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const name = cashierName(row.cashier_id, row.name);
  const bonoValue = bono.trim() === "" ? null : Number(bono);
  const value = amount.trim() === "" ? null : Number(amount);
  const ready = bonoValue != null && value != null;
  // Only the owner gets the system's cash before saving.
  const diff = value == null || row.cash == null ? 0 : round2(value - row.cash);

  async function save() {
    if (bonoValue == null || value == null) return;
    setSaving(true);
    try {
      const res = await CashIn.receive({ cashier_id: row.cashier_id, bono: bonoValue, amount: value });
      if (res.all_done) toast.success("All cash is taken. Well done!");
      setAsking(false);
      setBono("");
      setAmount("");
      onSaved(res.record);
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

      {row.cash != null && (
        <div className="rounded-card bg-success/10 p-4">
          <p className="text-sm font-medium text-success">Cash to take</p>
          <p className="text-[32px] leading-tight font-semibold text-success tabular-nums">{formatETB(row.cash)}</p>
        </div>
      )}

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) setAsking(true);
        }}>
        <MoneyBox
          id={`bono-${row.cashier_id}`}
          label="Bono amount"
          hint="Add up the day's sales on the paper bonos."
          value={bono}
          onChange={setBono}
        />
        <MoneyBox id={`got-${row.cashier_id}`} label="Money you received" value={amount} onChange={setAmount} />
        {diff !== 0 && (
          <p className={cn("text-sm font-medium", diff < 0 ? "text-destructive" : "text-success")}>{cashDiffText(diff)}</p>
        )}
        <Button type="submit" className="h-12 w-full px-6 text-base" disabled={!ready}>
          <CircleCheckIcon />
          I received it
        </Button>
      </form>

      <Dialog open={asking} onOpenChange={(o) => !o && !saving && setAsking(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Did you receive {amount}?", { amount: formatETB(value ?? 0) })}</DialogTitle>
            <DialogDescription>{t("From {name}. This can't be changed later.", { name })}</DialogDescription>
          </DialogHeader>
          <p className="rounded-card bg-muted/60 p-3 text-sm font-medium tabular-nums">
            {t("Bono: {amount}", { amount: formatETB(bonoValue ?? 0) })}
          </p>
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

/**
 * After "I received it": the bono amount, the cash received and, now for the
 * first time, the system's amount (orders in the system), with what is short.
 */
export function HandoverResult({ record, onClose }: { record: CashRecord | null; onClose: () => void }) {
  const r = record;
  return (
    <Dialog open={!!r} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {r && (
          <>
            <DialogHeader>
              <DialogTitle>{t("Saved: {amount} from {name}", { amount: formatETB(r.received), name: cashierName(r.cashier_id, r.cashier_name) })}</DialogTitle>
              <DialogDescription>Compare the bono and the cash with the system.</DialogDescription>
            </DialogHeader>
            <dl className="space-y-2">
              {r.bono != null && <ResultRow label="Bono" amount={r.bono} />}
              <ResultRow label="Money you received" amount={r.received} />
              <ResultRow label="System (orders)" amount={r.system_cash} strong />
            </dl>
            <div className="space-y-2">
              {r.difference === 0 && (r.bono_difference ?? 0) === 0 ? (
                <p className="rounded-card bg-success/10 p-3 text-sm font-medium text-success">All match.</p>
              ) : (
                <>
                  {r.difference !== 0 && (
                    <p className={cn("rounded-card p-3 text-sm font-medium", r.difference < 0 ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success")}>
                      {cashDiffText(r.difference)}
                    </p>
                  )}
                  {r.bono_difference != null && r.bono_difference !== 0 && (
                    <p className="rounded-card bg-warning-soft p-3 text-sm font-medium text-warning">
                      {bonoDiffText(r.bono_difference)}
                    </p>
                  )}
                </>
              )}
            </div>
            <DialogFooter>
              <Button onClick={onClose} className="w-full sm:w-auto">
                OK
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ResultRow({ label, amount, strong }: { label: string; amount: number; strong?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 rounded-card p-3", strong ? "bg-primary/10" : "bg-muted/50")}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{formatETB(amount)}</dd>
    </div>
  );
}

/** Cash already taken: who, how much, the bono amount, and any money short. */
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
            <p className="tabular-nums">
              {r.bono != null ? `${t("Bono: {amount}", { amount: formatETB(r.bono) })} · ` : ""}
              {t("System: {amount}", { amount: formatETB(r.system_cash) })}
            </p>
          </div>
          {r.difference !== 0 && (
            <p className={cn("mt-1 text-sm font-medium", r.difference < 0 ? "text-destructive" : "text-success")}>
              {cashDiffText(r.difference)}
            </p>
          )}
          {r.bono_difference != null && r.bono_difference !== 0 && (
            <p className="mt-1 text-sm font-medium text-warning">{bonoDiffText(r.bono_difference)}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The two expense boxes: what for, how much. */
export function ExpenseBoxes({
  idPrefix,
  what,
  amount,
  onWhat,
  onAmount,
}: {
  idPrefix: string;
  what: string;
  amount: string;
  onWhat: (v: string) => void;
  onAmount: (v: string) => void;
}) {
  return (
    <>
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-what`} className="text-sm font-medium">
          What for?
        </label>
        <Input
          id={`${idPrefix}-what`}
          value={what}
          maxLength={200}
          autoComplete="off"
          placeholder="Example: broker, nails"
          onChange={(e) => onWhat(e.target.value)}
          className="h-12 text-lg"
        />
      </div>
      <MoneyBox id={`${idPrefix}-amount`} label="How much?" value={amount} onChange={onAmount} />
    </>
  );
}

/** "Changed · was: Nails 50 ETB" — what an expense was before its first change. */
export function WasLine({ edits }: { edits: ExpenseEdit[] }) {
  if (!edits.length) return null;
  const first = edits[0];
  return (
    <span className="mt-1 block text-sm font-medium text-warning">
      {t("Changed · was: {what} {amount}", { what: first.old_what, amount: formatETB(first.old_amount) })}
    </span>
  );
}

/** Owner and F&B manager: the control person's expenses, with any changes. */
export function ControlExpenseList({ rows, empty }: { rows: ControlExpense[]; empty: string }) {
  if (!rows.length) return <p className="rounded-card bg-muted/60 p-4 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-2">
      {rows.map((x) => (
        <li key={x.id} className="rounded-card bg-muted/50 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 truncate font-semibold">{x.what}</p>
            <p className="font-semibold tabular-nums">{formatETB(x.amount)}</p>
          </div>
          <p className="text-sm text-muted-foreground">
            {paidWhen(x.at)}
            {x.by_name ? ` · ${x.by_name}` : ""}
          </p>
          {x.edits.map((e, i) => (
            <p key={i} className="mt-1 text-sm font-medium text-warning">
              {t("Changed {time} · was: {what} {amount}", {
                time: paidWhen(e.at),
                what: e.old_what,
                amount: formatETB(e.old_amount),
              })}
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
}
