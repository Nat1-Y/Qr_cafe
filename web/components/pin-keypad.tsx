import { DeleteIcon } from "@/components/icons";

import { cn } from "@/lib/utils";

const KEY =
  "flex size-16 items-center justify-center rounded-full bg-card text-2xl font-normal text-foreground shadow-soft transition-[background-color,color,transform] duration-150 outline-none hover:text-primary active:scale-95 active:bg-highlight motion-reduce:active:scale-100 focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50 sm:size-[72px]";
const QUIET = "bg-transparent text-muted-foreground shadow-none hover:bg-primary/[0.06]";

/** PIN keypad with large round keys. */
export function PinKeypad({
  onDigit,
  onClear,
  onBackspace,
  disabled,
}: {
  onDigit: (digit: string) => void;
  onClear: () => void;
  onBackspace: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="mx-auto grid w-fit grid-cols-3 gap-4">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
        <button key={d} type="button" className={KEY} onClick={() => onDigit(d)} disabled={disabled}>
          {d}
        </button>
      ))}
      <button type="button" className={cn(KEY, QUIET, "text-sm font-semibold")} onClick={onClear} disabled={disabled}>
        Clear
      </button>
      <button type="button" className={KEY} onClick={() => onDigit("0")} disabled={disabled}>
        0
      </button>
      <button
        type="button"
        className={cn(KEY, QUIET)}
        onClick={onBackspace}
        disabled={disabled}
        aria-label="Delete last number">
        <DeleteIcon className="size-6" />
      </button>
    </div>
  );
}

/** Row of PIN dots: pale when empty, sky blue when entered. */
export function PinDots({ length, filled, className }: { length: number; filled: number; className?: string }) {
  return (
    <div className={cn("flex gap-3", className)} aria-label={`${filled} of ${length} numbers typed`}>
      {Array.from({ length }).map((_, i) => (
        <span
          key={i}
          className={cn(
            "size-3.5 rounded-full transition-[background-color,transform] duration-200",
            filled > i ? "scale-110 bg-primary" : "bg-input",
          )}
        />
      ))}
    </div>
  );
}
