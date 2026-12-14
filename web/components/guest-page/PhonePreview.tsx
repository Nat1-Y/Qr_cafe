"use client";

import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * A small phone showing the guest page's first screen as the owner edits it:
 * logo, café name, welcome message and the table buttons. Built from the same
 * colours as the real guest page, so what you see is what guests get.
 */
export function PhonePreview({
  name,
  message,
  logoSrc,
  className,
}: {
  name: string;
  message: string;
  logoSrc: string | null;
  className?: string;
}) {
  const initial = name.trim().charAt(0).toUpperCase() || "☕";
  return (
    <div
      role="img"
      aria-label={t("Preview of your guest page: Welcome to {name}", { name })}
      className={cn("relative w-[248px] shrink-0 select-none", className)}>
      {/* Phone body */}
      <div className="rounded-[2.4rem] bg-[#1a1210] p-[9px] shadow-[0_24px_48px_-20px_rgb(40_20_10/45%),inset_0_0_0_1.5px_rgb(255_255_255/8%)]">
        <div className="relative h-[500px] overflow-hidden rounded-[1.9rem] bg-background">
          {/* Notch */}
          <div aria-hidden className="absolute top-2 left-1/2 z-10 h-[18px] w-[76px] -translate-x-1/2 rounded-full bg-[#1a1210]" />

          {/* Hero */}
          <div className="relative overflow-hidden bg-[linear-gradient(180deg,var(--highlight)_0%,var(--background)_100%)] px-4 pt-9 pb-4 text-center">
            <div aria-hidden className="absolute -top-12 -right-10 size-36 rounded-full border-[9px] border-primary/[0.05]" />
            <div className="flex justify-end">
              <span className="rounded-full border border-border bg-card/80 px-2 py-0.5 text-[9px] font-medium text-foreground">አማርኛ</span>
            </div>
            <div className="mt-1 flex flex-col items-center gap-1.5">
              {logoSrc ? (
                // eslint-disable-next-line @next/next/no-img-element -- blob: previews and API URLs, shown as-is
                <img src={logoSrc} alt="" className="size-11 rounded-full bg-card object-cover shadow-sm ring-1 ring-border" />
              ) : (
                <span className="flex size-11 items-center justify-center rounded-full bg-primary text-base font-semibold text-primary-foreground shadow-sm">
                  {initial}
                </span>
              )}
              <p className="text-[15px] leading-tight font-semibold tracking-tight break-words text-foreground [overflow-wrap:anywhere]">{t("Welcome to {value}", { value: name || "your café" })}</p>
              <p className="line-clamp-3 px-2 text-[10px] leading-snug text-muted-foreground">
                {message || "Order from your phone. We'll bring it to your table."}
              </p>
            </div>
          </div>

          {/* Table picker */}
          <div className="px-4">
            <div className="flex items-center justify-center gap-1">
              <span className="flex size-4 items-center justify-center rounded-full bg-primary text-[8px] font-semibold text-primary-foreground">1</span>
              <span className="text-[9px] font-medium text-foreground">Table</span>
              <span className="h-px w-2.5 bg-border" />
              <span className="flex size-4 items-center justify-center rounded-full border border-border bg-card text-[8px] text-muted-foreground">2</span>
              <span className="h-px w-2.5 bg-border" />
              <span className="flex size-4 items-center justify-center rounded-full border border-border bg-card text-[8px] text-muted-foreground">3</span>
            </div>
            <p className="mt-2.5 text-center text-[12px] font-semibold tracking-tight text-foreground">Which table are you at?</p>
            <p className="text-center text-[9px] text-muted-foreground">Look for the number on your table.</p>
            <div className="mt-2.5 grid grid-cols-3 gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <div key={n} className="flex flex-col items-center rounded-lg border border-border bg-card pt-1.5 pb-2 shadow-sm">
                  <span className="text-[6px] font-medium tracking-wider text-muted-foreground uppercase">Table</span>
                  <span className="text-[15px] leading-none font-semibold text-foreground">{n}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
