"use client";

import { CheckIcon, Loader2 } from "@/components/icons";
import { cn } from "@/lib/utils";

/** One printer (or "no printer") to tap, with a tick on the picked one. */
export function PrinterChoice({ on, busy, disabled, onClick, icon, children }: {
  on: boolean;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-4 rounded-2xl p-4 text-left outline-none transition focus-visible:ring-4 focus-visible:ring-ring",
        on ? "bg-success/10" : "bg-muted/40 hover:bg-muted",
      )}>
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-card text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1">{children}</span>
      {busy ? (
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      ) : (
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", on ? "bg-[#13875c] text-white" : "bg-card text-transparent")}>
          <CheckIcon className="size-5" />
        </span>
      )}
    </button>
  );
}
