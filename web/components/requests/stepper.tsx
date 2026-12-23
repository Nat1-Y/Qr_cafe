"use client";

import { tr } from "@/lib/i18n";
import { MinusIcon, PlusIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { Tone } from "@/components/layout/sidebar/nav-data";

/** − [ n ] +  Big buttons, easy to hit with a thumb. */
export function Stepper({
  value,
  max,
  onChange,
  tone,
  step = 1,
  label,
}: {
  value: number;
  max?: number;
  onChange: (n: number) => void;
  tone: Tone;
  /** How much one tap adds (a bottle = 40 shots). */
  step?: number;
  label?: string;
}) {
  const set = (n: number) => onChange(Math.max(0, max != null ? Math.min(max, n) : n));
  const shown = Math.floor(value / step);
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        aria-label="Less"
        disabled={value < step}
        onClick={() => set(value - step)}
        className="grid size-11 place-items-center rounded-full bg-muted text-foreground outline-none transition-colors hover:bg-muted/70 focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-40">
        <MinusIcon className="size-5" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        aria-label={label ?? "How many"}
        value={shown || ""}
        placeholder="0"
        onChange={(e) => set(Math.floor(Number(e.target.value) || 0) * step + (value % step))}
        className="h-11 w-14 rounded-xl bg-muted/60 text-center text-lg font-bold text-foreground tabular-nums outline-none focus-visible:ring-4 focus-visible:ring-ring"
      />
      <button
        type="button"
        aria-label="More"
        disabled={max != null && value + step > max}
        onClick={() => set(value + step)}
        className={cn(
          "grid size-11 place-items-center rounded-full text-white outline-none transition-[filter] hover:brightness-110 focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-40",
          tone.bold,
        )}>
        <PlusIcon className="size-5" />
      </button>
    </div>
  );
}

type Sized = { unit: string; big_unit?: string | null; per_big?: number | null };

/** The bigger unit, when the item has one (bottle of 40 shots). */
export function bigOf(i: Sized): { unit: string; per: number } | null {
  return i.big_unit && i.per_big && i.per_big > 1 && i.big_unit !== i.unit ? { unit: i.big_unit, per: i.per_big } : null;
}

/** "2 bottles + 5 shots", or "12 kg" when there is no bigger unit. */
export function amountText(qty: number, i: Sized): string {
  const big = bigOf(i);
  if (!big || qty < big.per) return `${qty} ${tr(i.unit)}`;
  const whole = Math.floor(qty / big.per);
  const rest = qty % big.per;
  return rest ? `${whole} ${tr(big.unit)} + ${rest} ${tr(i.unit)}` : `${whole} ${tr(big.unit)}`;
}

/**
 * How many to ask for. Items counted in shots get two pickers side by side:
 * bottles and shots. The total is always in the small unit.
 */
export function AmountPicker({
  value,
  max,
  onChange,
  tone,
  item,
}: {
  value: number;
  max?: number;
  onChange: (n: number) => void;
  tone: Tone;
  item: Sized;
}) {
  const big = bigOf(item);
  if (!big) {
    return (
      <div className="flex items-center gap-2">
        <Stepper value={value} max={max} onChange={onChange} tone={tone} />
        <span className="w-14 text-sm font-semibold text-muted-foreground">{tr(item.unit)}</span>
      </div>
    );
  }
  const whole = Math.floor(value / big.per);
  const rest = value % big.per;
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
      <div className="flex items-center gap-2">
        <Stepper value={value} max={max} onChange={onChange} tone={tone} step={big.per} label={tr(big.unit)} />
        <span className="w-14 text-sm font-semibold text-muted-foreground">{tr(big.unit)}</span>
      </div>
      <div className="flex items-center gap-2">
        <Stepper
          value={rest}
          // Shots past a full bottle turn into a bottle.
          max={max != null ? Math.max(0, max - whole * big.per) : undefined}
          onChange={(n) => onChange(whole * big.per + n)}
          tone={tone}
          label={tr(item.unit)}
        />
        <span className="w-14 text-sm font-semibold text-muted-foreground">{tr(item.unit)}</span>
      </div>
    </div>
  );
}
