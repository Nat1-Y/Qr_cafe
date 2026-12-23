"use client";

import { useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { CircleCheckIcon, Loader2, PlusIcon, XIcon } from "@/components/icons";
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
  type BonoLine,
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

/** One bono line as typed (text boxes). */
type BonoDraft = { key: number; name: string; count: string; amount: string };

let nextKey = 1;
const emptyLine = (): BonoDraft => ({ key: nextKey++, name: "", count: "", amount: "" });
const isBlank = (l: BonoDraft) => !l.name.trim() && !l.count.trim() && !l.amount.trim();

/** Bono names typed before on this phone, offered when he types a new line. */
const NAMES_KEY = "qrcafe.bono-names";
function readNames(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(NAMES_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 40) : [];
  } catch {
    return [];
  }
}
function rememberNames(names: string[]) {
  try {
    const all = [...new Set([...names, ...readNames()])].slice(0, 40);
    localStorage.setItem(NAMES_KEY, JSON.stringify(all));
  } catch {
    /* private mode: no suggestions, nothing else breaks */
  }
}

/** "1 kilo × 12". */
const lineText = (l: BonoLine) => `${l.name} × ${l.count}`;

/**
 * The bono lines: one row per kind of paper bono, three boxes side by side
 * (name · how many · birr), and "Add another bono" for the next kind.
 */
function BonoBoxes({
  idPrefix,
  lines,
  onChange,
}: {
  idPrefix: string;
  lines: BonoDraft[];
  onChange: (lines: BonoDraft[]) => void;
}) {
  // Cards appear only after the page loads its data, so this runs in the browser.
  const [names] = useState<string[]>(() => (typeof window === "undefined" ? [] : readNames()));
  const set = (key: number, patch: Partial<BonoDraft>) =>
    onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const total = round2(lines.reduce((sum, l) => sum + (l.amount.trim() ? Number(l.amount) || 0 : 0), 0));
  const anyBirr = lines.some((l) => l.amount.trim());
  const cols = "grid grid-cols-[minmax(0,1fr)_4.25rem_6.5rem_2.25rem] items-center gap-2";
  const listId = `${idPrefix}-names`;

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Bono sold</p>
      <p className="text-xs text-muted-foreground">Write each bono on its own line. Birr is not a must.</p>
      <div className={cn(cols, "text-xs font-medium text-muted-foreground")}>
        <span>Bono name</span>
        <span>How many</span>
        <span>Birr</span>
        <span />
      </div>
      <datalist id={listId}>
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {lines.map((l, i) => (
        <div key={l.key} className={cols}>
          <Input
            aria-label={t("Bono name")}
            list={listId}
            value={l.name}
            maxLength={60}
            autoComplete="off"
            placeholder={i === 0 ? t("Example: 1 kilo") : ""}
            onChange={(e) => set(l.key, { name: e.target.value })}
            className="h-12 text-base"
          />
          <Input
            aria-label={t("How many")}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            value={l.count}
            onChange={(e) => set(l.key, { count: e.target.value.replace(/\D/g, "").slice(0, 7) })}
            className="h-12 px-2 text-center text-lg font-semibold tabular-nums"
          />
          <Input
            aria-label={t("Birr")}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={l.amount}
            onChange={(e) => set(l.key, { amount: moneyText(e.target.value) })}
            className="h-12 px-2 text-right text-lg font-semibold tabular-nums"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Remove")}
            className="size-9 text-muted-foreground"
            onClick={() => onChange(lines.length > 1 ? lines.filter((x) => x.key !== l.key) : [emptyLine()])}>
            <XIcon />
          </Button>
        </div>
      ))}
      <Button type="button" variant="ghost" className="h-11 px-3 text-primary" onClick={() => onChange([...lines, emptyLine()])}>
        <PlusIcon />
        Add another bono
      </Button>
      {anyBirr && (
        <p className="rounded-card bg-muted/60 p-3 text-sm font-medium tabular-nums">
          {t("Bono total: {amount}", { amount: formatETB(total) })}
        </p>
      )}
    </div>
  );
}

/** Bono lines in a short list: "1 kilo × 12 · 3,000 ETB". */
export function BonoLinesView({ lines, className }: { lines: BonoLine[]; className?: string }) {
  if (!lines.length) return null;
  return (
    <ul className={cn("space-y-1", className)}>
      {lines.map((l, i) => (
        <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
          <span className="min-w-0 truncate">{lineText(l)}</span>
          {l.amount != null && <span className="font-medium tabular-nums">{formatETB(l.amount)}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * One cashier: the bono lines (name, how many, birr), a box for the cash
 * counted, then "I received it". The control person does not see the system's
 * cash here (row.cash is null for him); he sees it in the answer after saving.
 */
export function CashierCard({ row, onSaved }: { row: CashierCash; onSaved: (record: CashRecord) => void }) {
  const [lines, setLines] = useState<BonoDraft[]>(() => [emptyLine()]);
  const [amount, setAmount] = useState("");
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const name = cashierName(row.cashier_id, row.name);
  const value = amount.trim() === "" ? null : Number(amount);
  const filled = lines.filter((l) => !isBlank(l));
  const linesOk = filled.every((l) => l.name.trim() && Number(l.count) > 0);
  const ready = value != null && linesOk;
  const bonos: BonoLine[] = filled.map((l) => ({
    name: l.name.trim(),
    count: Number(l.count),
    amount: l.amount.trim() ? Number(l.amount) : null,
  }));
  const bonoSum = bonos.some((b) => b.amount != null) ? round2(bonos.reduce((s2, b) => s2 + (b.amount ?? 0), 0)) : null;
  // Only the owner gets the system's cash before saving.
  const diff = value == null || row.cash == null ? 0 : round2(value - row.cash);

  async function save() {
    if (!ready || value == null) return;
    setSaving(true);
    try {
      const res = await CashIn.receive({ cashier_id: row.cashier_id, bonos, amount: value });
      rememberNames(bonos.map((b) => b.name));
      if (res.all_done) toast.success("All cash is taken. Well done!");
      setAsking(false);
      setLines([emptyLine()]);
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
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) setAsking(true);
        }}>
        <BonoBoxes idPrefix={`bono-${row.cashier_id}`} lines={lines} onChange={setLines} />
        {!linesOk && (
          <p className="text-sm font-medium text-warning">Each bono needs a name and how many.</p>
        )}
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
          <div className="space-y-2 rounded-card bg-muted/60 p-3">
            <p className="text-sm font-medium">{bonos.length ? "Bono sold" : "No bono written."}</p>
            <BonoLinesView lines={bonos} />
            {bonoSum != null && (
              <p className="border-t border-border/60 pt-2 text-sm font-semibold tabular-nums">
                {t("Bono total: {amount}", { amount: formatETB(bonoSum) })}
              </p>
            )}
          </div>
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
            {r.bonos?.length > 0 && <BonoLinesView lines={r.bonos} className="rounded-card bg-muted/50 p-3" />}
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
          {r.bonos?.length > 0 && <BonoLinesView lines={r.bonos} className="mt-2 rounded-card bg-card/70 p-2.5" />}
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
