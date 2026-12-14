import { t } from "@/lib/i18n";
import { DeleteIcon } from "@/components/icons";

import { cn } from "@/lib/utils";

const KEY =
  "flex size-[72px] items-center justify-center rounded-full bg-card text-[28px] font-normal text-foreground shadow-soft transition-[background-color,color,transform] duration-100 outline-none select-none [touch-action:manipulation] hover:text-primary active:scale-90 active:bg-highlight motion-reduce:active:scale-100 focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50 sm:size-20";
const QUIET = "bg-transparent text-muted-foreground shadow-none hover:bg-primary/[0.06]";

/** PIN keypad with large round keys. Leave out `onClear` for an empty corner. */
export function PinKeypad({
  onDigit,
  onClear,
  onBackspace,
  disabled,
}: {
  onDigit: (digit: string) => void;
  onClear?: () => void;
  onBackspace: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="mx-auto grid w-fit grid-cols-3 gap-x-6 gap-y-4 sm:gap-x-7">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
        <button key={d} type="button" className={KEY} onClick={() => onDigit(d)} disabled={disabled}>
          {d}
        </button>
      ))}
      {onClear ? (
        <button type="button" className={cn(KEY, QUIET, "text-sm font-semibold")} onClick={onClear} disabled={disabled}>
          Clear
        </button>
      ) : (
        <span aria-hidden />
      )}
      <button type="button" className={KEY} onClick={() => onDigit("0")} disabled={disabled}>
        0
      </button>
      <button
        type="button"
        className={cn(KEY, QUIET)}
        onClick={onBackspace}
        disabled={disabled}
        aria-label="Delete last number">
        <DeleteIcon className="size-7" />
      </button>
    </div>
  );
}

/** Row of PIN dots: pale when empty, sky blue when entered, red on a wrong PIN. */
export function PinDots({
  length,
  filled,
  error = false,
  className,
}: {
  length: number;
  filled: number;
  error?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex gap-4", className)} aria-label={t("{filled} of {length} numbers typed", { filled, length })}>
      {Array.from({ length }).map((_, i) => (
        <span
          key={i}
          className={cn(
            "size-4 rounded-full transition-[background-color,transform] duration-150",
            error ? "bg-destructive" : filled > i ? "scale-110 bg-primary" : "bg-input",
          )}
        />
      ))}
    </div>
  );
}
