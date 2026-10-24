"use client";

// Shared pieces of the guest app: clean and calm, but easy for anyone — text
// from 15px, every tap target at least 44px, words next to every icon, and
// nothing that only works with a swipe or a long press.
import { forwardRef, useEffect, useState, useSyncExternalStore, type ButtonHTMLAttributes } from "react";
import Image from "next/image";
import { CheckIcon, CoffeeIcon, MinusIcon, PlusIcon, Trash2Icon, UtensilsCrossedIcon, WifiOffIcon, type LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/customer/i18n";
import { resolveImageUrl } from "@/lib/customer/api";

type BigButtonVariant = "primary" | "secondary" | "success" | "quiet";

const bigButtonStyles: Record<BigButtonVariant, string> = {
  primary: "bg-primary text-primary-foreground shadow-pop hover:bg-primary-hover active:scale-[0.99]",
  success: "bg-success text-success-foreground shadow-pop hover:opacity-95 active:scale-[0.99]",
  secondary: "border border-border bg-card text-foreground shadow-sm hover:bg-row-hover active:scale-[0.99]",
  quiet: "text-primary underline-offset-4 hover:underline",
};

/** The guest app's one button: full width, comfortable to tap, always labelled with words. */
export const BigButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BigButtonVariant; size?: "xl" | "lg" }
>(function BigButton({ variant = "primary", size = "xl", className, type = "button", ...props }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex w-full items-center justify-center gap-2 rounded-2xl px-5 text-[0.9375rem] transition-[background-color,border-color,transform,opacity] outline-none select-none focus-visible:ring-4 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 motion-reduce:transition-none motion-reduce:active:scale-100 [&_svg]:size-[1.125rem] [&_svg]:shrink-0",
        size === "xl" ? "min-h-[3.25rem] py-2.5 font-semibold" : "min-h-12 py-2 font-medium",
        bigButtonStyles[variant],
        className,
      )}
      {...props}
    />
  );
});

export function LanguageToggle({ className }: { className?: string }) {
  const { lang, setLang, t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => setLang(lang === "en" ? "am" : "en")}
      aria-label={t("switchToLabel")}
      className={cn(
        "inline-flex h-9 min-w-11 shrink-0 items-center justify-center rounded-full border border-border bg-card/80 px-3.5 text-sm font-medium text-foreground shadow-sm backdrop-blur transition-colors hover:bg-row-hover focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none",
        className,
      )}>
      {/* In English the only Ethiopic on screen is this label: draw it with the
          phone's own font so English guests don't download the 200 KB
          Ethiopic webfont just for one word. */}
      <span lang={lang === "en" ? "am" : "en"} className={lang === "en" ? "font-[system-ui,sans-serif]" : undefined}>
        {t("switchTo")}
      </span>
    </button>
  );
}

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

export function OfflineBanner() {
  const online = useOnline();
  const { t } = useI18n();
  if (online) return null;
  return (
    <div role="status" className="sticky top-0 z-50 flex items-center gap-2.5 bg-warning-soft px-4 py-2.5 text-sm font-medium text-warning">
      <WifiOffIcon className="size-4 shrink-0" aria-hidden />
      {t("offline")}
    </div>
  );
}

/** Menu photo, or a warm illustrated tile when there's none (or it fails). */
export function ItemImage({
  src,
  name,
  drink,
  sizes,
  className,
  priority = false,
  icon,
  tint = "from-highlight to-secondary",
}: {
  src: string | null;
  name: string;
  drink: boolean;
  sizes: string;
  className?: string;
  priority?: boolean;
  /** What the dish is, for the no-photo tile (see lib/customer/menu-look). */
  icon?: LucideIcon;
  tint?: string;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const url = resolveImageUrl(src);
  const Icon = icon ?? (drink ? CoffeeIcon : UtensilsCrossedIcon);
  return (
    <div className={cn("relative overflow-hidden bg-secondary", className)}>
      {url && !failed ? (
        <Image
          src={url}
          alt={t("imageOf", { name })}
          fill
          sizes={sizes}
          // Owner photos come from any host; serve them as-is (still lazy).
          unoptimized
          priority={priority}
          onError={() => setFailed(true)}
          className="object-cover"
        />
      ) : (
        <div aria-hidden className={cn("relative flex h-full w-full items-center justify-center bg-gradient-to-br text-primary/70", tint)}>
          {/* A soft plate under the icon. */}
          <span className="absolute size-[52%] max-h-24 max-w-24 rounded-full bg-card/50" />
          <Icon className="relative size-[28%] max-h-12 max-w-12" strokeWidth={1.3} />
        </div>
      )}
    </div>
  );
}

/** − n + control. At the minimum, "−" becomes a bin that removes the item. */
export function QuantityControl({
  value,
  onChange,
  name,
  min = 1,
  max = 50,
  removable = false,
  size = "lg",
  className,
}: {
  value: number;
  onChange: (next: number) => void;
  name: string;
  min?: number;
  max?: number;
  /** At `min`, the minus button removes the item (calls onChange(min - 1)). */
  removable?: boolean;
  /** "md" fits inside a two-column menu tile. */
  size?: "lg" | "md";
  className?: string;
}) {
  const { t } = useI18n();
  const atMin = value <= min;
  const btn = cn(
    "flex shrink-0 items-center justify-center border text-foreground transition-colors focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-40",
    size === "lg" ? "size-12 rounded-xl [&_svg]:size-5" : "size-11 rounded-xl [&_svg]:size-[1.125rem]",
  );
  return (
    <div role="group" aria-label={`${t("quantity")} ${name}`} className={cn("flex items-center gap-1", className)}>
      <button
        type="button"
        className={cn(btn, atMin && removable ? "border-transparent bg-destructive-soft text-destructive" : "border-border bg-card hover:bg-row-hover")}
        onClick={() => onChange(value - 1)}
        disabled={atMin && !removable}
        aria-label={atMin && removable ? t("removeItem", { name }) : t("decrease")}>
        {atMin && removable ? <Trash2Icon aria-hidden /> : <MinusIcon aria-hidden />}
      </button>
      <output aria-live="polite" className={cn("flex-1 text-center font-semibold text-foreground tabular-nums", size === "lg" ? "min-w-10 text-lg" : "min-w-6 text-base")}>
        {value}
      </output>
      <button
        type="button"
        className={cn(btn, "border-primary bg-primary text-primary-foreground hover:bg-primary-hover")}
        onClick={() => onChange(value + 1)}
        disabled={value >= max}
        aria-label={t("increase")}>
        <PlusIcon aria-hidden />
      </button>
    </div>
  );
}

/** "Table · Choose · Send": where the guest is in three plain steps. */
export function StepDots({ step }: { step: 1 | 2 | 3 }) {
  const { t } = useI18n();
  const labels = [t("stepTable"), t("stepChoose"), t("stepSend")];
  return (
    <ol aria-label={t("steps")} className="flex items-center gap-1.5">
      {labels.map((label, i) => {
        const n = i + 1;
        const done = n < step;
        const current = n === step;
        return (
          <li key={label} aria-current={current ? "step" : undefined} className="flex items-center gap-1.5">
            {i > 0 ? <span aria-hidden className={cn("h-px w-4", n <= step ? "bg-primary" : "bg-border")} /> : null}
            <span
              className={cn(
                "flex size-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                done && "bg-primary/15 text-primary",
                current && "bg-primary text-primary-foreground",
                !done && !current && "border border-border bg-card text-muted-foreground",
              )}>
              {done ? <CheckIcon className="size-3.5" strokeWidth={3} aria-hidden /> : n}
            </span>
            <span className={cn("text-sm font-medium", current ? "text-foreground" : "sr-only sm:not-sr-only sm:text-muted-foreground")}>
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function MenuSkeleton() {
  return (
    <div aria-hidden className="mx-auto max-w-lg space-y-5 px-4 pt-4">
      <div className="flex gap-2 overflow-hidden">
        {[88, 120, 96, 110].map((w) => (
          <Skeleton key={w} className="h-10 shrink-0 rounded-full" style={{ width: w }} />
        ))}
      </div>
      <Skeleton className="h-6 w-36" />
      <div className="grid grid-cols-2 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-2 rounded-2xl border border-border bg-card p-1.5">
            <Skeleton className="aspect-[4/3] w-full rounded-xl" />
            <Skeleton className="mx-1 h-4 w-3/4" />
            <Skeleton className="h-11 w-full rounded-xl" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function WelcomeSkeleton() {
  return (
    <div aria-hidden className="flex min-h-dvh flex-col items-center gap-5 px-6 pt-20">
      <Skeleton className="size-16 rounded-full" />
      <Skeleton className="h-7 w-56" />
      <Skeleton className="h-4 w-64" />
      <div className="mt-8 grid w-full max-w-md grid-cols-3 gap-3">
        {[...Array(9)].map((_, i) => (
          <Skeleton key={i} className="h-20 rounded-2xl" />
        ))}
      </div>
    </div>
  );
}

/** Announces text to screen readers without showing it. */
export function LiveRegion({ message }: { message: string }) {
  const [shown, setShown] = useState("");
  // Re-set on each new message so repeats are still announced.
  useEffect(() => {
    const id = window.setTimeout(() => setShown(message), 50);
    return () => window.clearTimeout(id);
  }, [message]);
  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {shown}
    </div>
  );
}
