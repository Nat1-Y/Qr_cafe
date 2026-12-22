"use client";

import { t } from "@/lib/i18n";
import { useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { CheckIcon, Loader2Icon, XIcon } from "@/components/icons";
import { StoreRequests, type StoreRequest, type StoreRequestLine } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// Workflow A (owner's switch in Settings → Purchase steps):
//   storekeeper asks → owner types prices → purchaser ticks items one by one
//   → owner checks the buying → F&B measures → owner's final OK → in store.
// Big, plain pieces: a price table for the owner, a tick list for the
// purchaser, and a money summary (given · spent · still with the purchaser).

const round = (n: number) => Math.round(n * 100) / 100;
/** "1,250.50" without "ETB", for sentences whose word list adds ብር. */
const num = (n: number) => formatETB(n).replace(/\s*ETB$/, "");

// ── where it is ──────────────────────────────────────────────────────────

const STEPS = ["Store asks", "Owner prices", "Purchaser buys", "Owner checks", "F&B checks", "Final OK"] as const;

function stepIndex(status: StoreRequest["status"]): number {
  switch (status) {
    case "sent_back":
      return 0;
    case "waiting_owner":
      return 1;
    case "approved":
      return 2;
    case "buy_check":
      return 3;
    case "checking":
      return 4;
    case "final_check":
      return 5;
    case "received":
      return 6;
    default:
      return -1;
  }
}

/** A row of six dots: done ones green, the one now in blue. */
export function FlowSteps({ r }: { r: StoreRequest }) {
  const now = stepIndex(r.status);
  if (now < 0) return null;
  return (
    <ol className="grid grid-cols-6 gap-1" aria-label="Steps">
      {STEPS.map((label, i) => {
        const done = i < now;
        const here = i === now;
        return (
          <li key={label} className="flex flex-col items-center gap-1 text-center">
            <span
              className={cn(
                "grid size-6 place-items-center rounded-full text-[11px] font-bold",
                done
                  ? "bg-[#13875c] text-white"
                  : here
                    ? "bg-[#0b72d0] text-white ring-4 ring-[#0b72d0]/20"
                    : "bg-muted text-muted-foreground",
              )}>
              {done ? <CheckIcon className="size-3.5" /> : i + 1}
            </span>
            <span className={cn("text-[10px] leading-tight", here ? "font-semibold text-foreground" : "text-muted-foreground")}>
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// ── the owner types prices ───────────────────────────────────────────────

/** Typed text by line id ("" until typed). */
export type PriceDraft = Record<string, string>;

export function priceOf(draft: PriceDraft, l: StoreRequestLine): number {
  const n = Number((draft[l.id ?? ""] ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function PriceTable({ r, draft, onChange }: { r: StoreRequest; draft: PriceDraft; onChange: (d: PriceDraft) => void }) {
  const total = round(r.items.reduce((s, l) => s + priceOf(draft, l) * l.quantity, 0));
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Type the price for one of each item. The system works out the rest.</p>
      <ul className="divide-y divide-border/60 rounded-2xl bg-muted/40">
        {r.items.map((l, i) => {
          const price = priceOf(draft, l);
          return (
            <li key={l.id ?? i} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[1fr_auto_auto]">
              <span className="min-w-0">
                <span className="block font-semibold text-foreground" data-no-translate>
                  {l.name}
                </span>
                <span className="block text-sm text-muted-foreground tabular-nums">
                  {l.quantity} {l.unit}
                </span>
              </span>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <span className="hidden sm:inline">Price for 1</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  aria-label={t("Price for 1 {unit}", { unit: l.unit })}
                  placeholder="0"
                  value={draft[l.id!] ?? ""}
                  onChange={(e) => onChange({ ...draft, [l.id!]: e.target.value })}
                  className={cn(
                    "h-11 w-28 rounded-xl bg-card px-3 text-right text-base font-semibold text-foreground tabular-nums shadow-soft outline-none focus-visible:ring-4 focus-visible:ring-ring",
                    !price && "bg-[#fdf1d6]",
                  )}
                />
              </label>
              <span className="col-span-2 text-right text-sm font-semibold text-foreground tabular-nums sm:col-span-1 sm:w-28">
                {price ? <>= {formatETB(round(price * l.quantity))}</> : "—"}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center justify-between rounded-2xl bg-[#e4f1fe] px-4 py-3">
        <span className="font-semibold text-[#0b72d0]">Total</span>
        <span className="text-xl font-bold text-[#0b72d0] tabular-nums">{formatETB(total)}</span>
      </div>
    </div>
  );
}

/** Every item has a price: [{ id, unit_price }], else null with a message shown. */
export function readyPrices(r: StoreRequest, draft: PriceDraft) {
  const prices = r.items.map((l) => ({
    id: l.id!,
    unit_price: priceOf(draft, l),
  }));
  const missing = r.items.find((l) => !priceOf(draft, l));
  if (missing) {
    toast.error(t("Type a price for {name}.", { name: missing.name }));
    return null;
  }
  return prices;
}

// ── money boxes ──────────────────────────────────────────────────────────

export function MoneyBoxes({ given, spent, left, leftLabel }: { given: number; spent: number; left: number; leftLabel: string }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <div className="rounded-2xl bg-[#e4f1fe] px-3 py-3">
        <p className="text-xs font-semibold text-[#0b72d0]">Money given</p>
        <p className="text-lg font-bold text-[#0b72d0] tabular-nums">{formatETB(given)}</p>
      </div>
      <div className="rounded-2xl bg-[#e1f6ee] px-3 py-3">
        <p className="text-xs font-semibold text-[#17855c]">Spent</p>
        <p className="text-lg font-bold text-[#17855c] tabular-nums">{formatETB(spent)}</p>
      </div>
      <div className={cn("rounded-2xl px-3 py-3", left > 0 ? "bg-[#fdebef]" : "bg-muted/60")}>
        <p className={cn("text-xs font-semibold", left > 0 ? "text-[#c23a5b]" : "text-muted-foreground")}>{leftLabel}</p>
        <p className={cn("text-lg font-bold tabular-nums", left > 0 ? "text-[#c23a5b]" : "text-muted-foreground")}>{formatETB(left)}</p>
      </div>
    </div>
  );
}

// ── the purchaser ticks items one by one ─────────────────────────────────

/**
 * One big row per item. A tap saves at once, so nothing is lost when the
 * phone sleeps at the market. The boxes add up what was spent and what is
 * still left with the purchaser.
 */
export function BuyList({ r }: { r: StoreRequest }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const isBought = (l: StoreRequestLine) => ticks[l.id!] ?? l.bought === true;

  async function flip(l: StoreRequestLine) {
    const next = !isBought(l);
    setTicks((all) => ({ ...all, [l.id!]: next }));
    setBusy(l.id!);
    try {
      await StoreRequests.tick(r.id, l.id!, next);
    } catch (e) {
      setTicks((all) => ({ ...all, [l.id!]: !next }));
      toast.error(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  const given = round(r.items.reduce((s, l) => s + (l.line_total ?? 0), 0));
  const spent = round(r.items.filter(isBought).reduce((s, l) => s + (l.line_total ?? 0), 0));

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Tap each item when you buy it.</p>
      <ul className="space-y-2">
        {r.items.map((l, i) => {
          const on = isBought(l);
          return (
            <li key={l.id ?? i}>
              <button
                type="button"
                aria-pressed={on}
                disabled={busy === l.id}
                onClick={() => flip(l)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring",
                  on ? "bg-[#e1f6ee]" : "bg-muted/50 hover:bg-muted",
                )}>
                <span
                  className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-full",
                    on ? "bg-[#13875c] text-white" : "bg-card text-transparent shadow-soft",
                  )}>
                  {busy === l.id ? <Loader2Icon className="size-4 animate-spin text-muted-foreground" /> : <CheckIcon className="size-5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-foreground" data-no-translate>
                    {l.name}
                  </span>
                  <span className="block text-sm text-muted-foreground tabular-nums">
                    {l.quantity} {l.unit} × {formatETB(l.unit_price ?? 0)}
                  </span>
                </span>
                <span className={cn("shrink-0 font-bold tabular-nums", on ? "text-[#17855c]" : "text-foreground")}>
                  {formatETB(l.line_total ?? 0)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <MoneyBoxes given={given} spent={spent} left={round(given - spent)} leftLabel="Still with you" />
    </div>
  );
}

// ── the owner sees what was bought ───────────────────────────────────────

/** Bought (green ✓) and not bought (red ✗), with the money. For the owner and the purchaser. */
export function BuySummary({ r }: { r: StoreRequest }) {
  const m = r.money;
  if (!m) return null;
  const bought = r.items.filter((l) => l.bought === true);
  const notBought = r.items.filter((l) => l.bought !== true);
  return (
    <div className="space-y-3">
      <p className="text-base font-semibold text-foreground">
        {t("From {given} ETB, {spent} ETB was spent.", {
          given: num(m.total),
          spent: num(m.spent),
        })}
      </p>
      <MoneyBoxes given={m.total} spent={m.spent} left={m.left} leftLabel="With the purchaser" />
      {m.left > 0 && (
        <p className="rounded-2xl bg-[#fdebef] px-4 py-3 text-sm font-semibold text-[#c23a5b]">
          {r.bought_by_name
            ? t("{amount} ETB is still with {name}.", {
                amount: num(m.left),
                name: r.bought_by_name,
              })
            : t("{amount} ETB is still with the purchaser.", {
                amount: num(m.left),
              })}
        </p>
      )}
      <ul className="divide-y divide-border/60 rounded-2xl bg-muted/40">
        {[...bought, ...notBought].map((l, i) => {
          const on = l.bought === true;
          return (
            <li key={l.id ?? i} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-white", on ? "bg-[#13875c]" : "bg-[#c23a5b]")}>
                {on ? <CheckIcon className="size-3.5" /> : <XIcon className="size-3.5" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block font-medium", on ? "text-foreground" : "text-[#c23a5b]")} data-no-translate>
                  {l.name}
                </span>
                <span className="block text-xs text-muted-foreground tabular-nums">
                  {on ? "Bought" : "Not bought"} · {l.quantity} {l.unit}
                </span>
              </span>
              <span className={cn("shrink-0 font-semibold tabular-nums", on ? "text-foreground" : "text-[#c23a5b] line-through")}>
                {formatETB(l.line_total ?? 0)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
