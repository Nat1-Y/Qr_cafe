"use client";

import { MinusIcon, PlusIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { Tone } from "@/components/layout/sidebar/nav-data";

/** − [ n ] + */
export function Stepper({ value, max, onChange, tone }: { value: number; max?: number; onChange: (n: number) => void; tone: Tone }) {
  const set = (n: number) => onChange(Math.max(0, max != null ? Math.min(max, n) : n));
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label="Less"
        disabled={value <= 0}
        onClick={() => set(value - 1)}
        className="grid size-9 place-items-center rounded-full bg-muted text-foreground outline-none transition-colors hover:bg-muted/70 focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-40">
        <MinusIcon className="size-4" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        aria-label="How many"
        value={value || ""}
        placeholder="0"
        onChange={(e) => set(Math.floor(Number(e.target.value) || 0))}
        className="h-9 w-14 rounded-xl bg-muted/60 text-center text-sm font-semibold text-foreground tabular-nums outline-none focus-visible:ring-4 focus-visible:ring-ring"
      />
      <button
        type="button"
        aria-label="More"
        disabled={max != null && value >= max}
        onClick={() => set(value + 1)}
        className={cn(
          "grid size-9 place-items-center rounded-full text-white outline-none transition-[filter] hover:brightness-110 focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-40",
          tone.bold,
        )}>
        <PlusIcon className="size-4" />
      </button>
    </div>
  );
}
