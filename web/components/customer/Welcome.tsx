"use client";

import { useState } from "react";
import Image from "next/image";
import { AlertCircleIcon, BookOpenIcon, ClockIcon, PhoneIcon, QrCodeIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/customer/i18n";
import type { GuestTable, Landing } from "@/lib/customer/types";
import { BigButton, LanguageToggle } from "./bits";
import { initialsOf } from "@/components/brand/brand-badge";
import { GuestPoweredBy } from "@/components/brand/nyt-promo";

export function CafeMark({ landing, size = "lg" }: { landing: Pick<Landing, "cafe">; size?: "xl" | "lg" | "sm" }) {
  const [failed, setFailed] = useState(false);
  const box = size === "xl" ? "size-[6.5rem]" : size === "lg" ? "size-16" : "size-9";
  // The café's (or its business's) logo; with none, its initials.
  const uploaded = landing.cafe.logo_url && !failed ? landing.cafe.logo_url : null;
  if (!uploaded) {
    return (
      <span
        aria-hidden
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full bg-brand-soft font-semibold tracking-tight text-primary shadow-soft",
          size === "xl" ? "text-3xl" : size === "lg" ? "text-xl" : "text-xs",
          box,
        )}>
        {initialsOf(landing.cafe.name)}
      </span>
    );
  }
  return (
    <span className={cn("relative block shrink-0 overflow-hidden rounded-full bg-white shadow-soft ring-1 ring-black/5", box)}>
      <Image
        src={uploaded}
        alt=""
        fill
        sizes={size === "xl" ? "104px" : size === "lg" ? "64px" : "36px"}
        unoptimized
        priority
        onError={() => setFailed(true)}
        className="object-contain p-[8%]"
      />
    </span>
  );
}

/**
 * Quiet top of the first screen: the café's badge and name on the cream page,
 * one short line under it. The name stands alone (no "Welcome to …" wrapper).
 */
function Hero({ landing }: { landing: Landing }) {
  const { t } = useI18n();
  return (
    <header className="relative px-5 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <div className="relative flex justify-end">
        <LanguageToggle />
      </div>

      <div className="relative mx-auto flex max-w-md flex-col items-center text-center motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500">
        <CafeMark landing={landing} size="lg" />
        <h1
          lang="am"
          className="mt-4 font-[family-name:var(--font-ethiopic)] text-[1.625rem] leading-[1.2] font-bold tracking-tight text-primary [overflow-wrap:anywhere]">
          {landing.cafe.name}
        </h1>
        <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">{landing.cafe.welcome_message || t("welcomeSub")}</p>
      </div>
    </header>
  );
}

/** Just the number (and the table's own label, if it has one): calm and quick to tap. */
function TableTile({ table, picked, onPick }: { table: GuestTable; picked: boolean; onPick: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={picked}
      aria-label={table.label ? `${t("table", { n: table.number })} · ${table.label}` : t("table", { n: table.number })}
      className={cn(
        "flex min-h-[4.25rem] flex-col items-center justify-center rounded-2xl px-1.5 py-2 text-center transition-[background-color,color,transform] outline-none focus-visible:ring-4 focus-visible:ring-ring active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100",
        picked ? "bg-primary text-primary-foreground" : "bg-card/80 text-foreground hover:bg-card",
      )}>
      <span className="text-2xl leading-none font-semibold tracking-tight tabular-nums">{table.number}</span>
      {table.label ? (
        <span className={cn("mt-1.5 line-clamp-1 max-w-full text-[0.6875rem] leading-tight", picked ? "text-primary-foreground/80" : "text-muted-foreground")}>
          {table.label}
        </span>
      ) : null}
    </button>
  );
}

/**
 * The first screen after scanning: who you're ordering from, and one question —
 * "Which table are you at?" — answered with a single tap on its number.
 */
export function Welcome({
  landing,
  pickedTableId,
  notice,
  onPick,
  onBrowse,
}: {
  landing: Landing;
  pickedTableId: string | null;
  /** Shown above the tables, e.g. "Please choose your table again." */
  notice?: string | null;
  onPick: (table: GuestTable) => void;
  /** Closed: look at the menu without ordering. */
  onBrowse: () => void;
}) {
  const { t } = useI18n();
  const closed = !landing.ordering.open;
  const few = landing.tables.length <= 4;

  return (
    <main className="min-h-dvh pb-[max(2rem,env(safe-area-inset-bottom))]">
      <Hero landing={landing} />

      <div className="mx-auto mt-10 max-w-md px-5">
        {closed ? (
          <section role="status" className="space-y-3 rounded-2xl bg-card p-5 shadow-soft">
            <p className="flex items-center gap-2 text-base font-semibold text-foreground">
              <ClockIcon className="size-[1.125rem] shrink-0 text-warning" aria-hidden />
              {t("closedTitle")}
            </p>
            <p className="text-[0.9375rem] text-body">{landing.ordering.reason ? t(`closed_${landing.ordering.reason}`) : null}</p>
            {landing.ordering.reason === "closed_now" && landing.ordering.hours ? (
              <p className="text-sm text-muted-foreground">
                {t("closedHours", { open: landing.ordering.hours.open, close: landing.ordering.hours.close })}
              </p>
            ) : null}
            <div className="space-y-2.5 pt-2">
              <BigButton variant="primary" onClick={onBrowse}>
                <BookOpenIcon aria-hidden />
                {t("seeMenu")}
              </BigButton>
              {landing.cafe.phone ? (
                <a
                  href={`tel:${landing.cafe.phone.replace(/\s+/g, "")}`}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-card px-5 text-[0.9375rem] font-medium text-foreground shadow-soft hover:bg-row-hover focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
                  <PhoneIcon className="size-[1.125rem]" aria-hidden />
                  {t("callCafe")}
                </a>
              ) : null}
            </div>
          </section>
        ) : (
          <section aria-labelledby="pick-table">
            <h2 id="pick-table" className="text-center text-lg font-semibold tracking-tight text-foreground">
              {t("pickTableTitle")}
            </h2>
            <p className="mt-1 text-center text-sm text-muted-foreground">{t("pickTableHint")}</p>

            {notice ? (
              <p role="alert" className="mt-4 flex items-start gap-2.5 rounded-xl bg-warning-soft px-4 py-3 text-sm font-medium text-warning">
                <AlertCircleIcon className="mt-px size-4 shrink-0" aria-hidden />
                {notice}
              </p>
            ) : null}

            <div className={cn("mt-6 grid gap-2.5", few ? "grid-cols-2" : "grid-cols-4")}>
              {landing.tables.map((table) => (
                <TableTile key={table.id} table={table} picked={table.id === pickedTableId} onPick={() => onPick(table)} />
              ))}
            </div>
          </section>
        )}
        <GuestPoweredBy placement="guest-welcome" className="mt-14" />
      </div>
    </main>
  );
}

/** Unknown or replaced QR codes. */
export function BrokenQr() {
  const { t } = useI18n();
  return (
    <main className="flex min-h-dvh flex-col px-6 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <div className="flex justify-end">
        <LanguageToggle />
      </div>
      <div className="mx-auto flex max-w-xs flex-1 flex-col items-center justify-center gap-3 text-center">
        <span className="mb-1 flex size-16 items-center justify-center rounded-full bg-secondary text-muted-foreground">
          <QrCodeIcon className="size-7" aria-hidden />
        </span>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{t("qrBrokenTitle")}</h1>
        <p className="text-[0.9375rem] text-muted-foreground">{t("qrBrokenBody")}</p>
      </div>
    </main>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex min-h-dvh max-w-xs flex-col items-center justify-center gap-4 px-6 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-warning-soft text-warning">
        <AlertCircleIcon className="size-6" aria-hidden />
      </span>
      <p className="text-[0.9375rem] text-foreground">{message}</p>
      <BigButton onClick={onRetry} className="mt-2">
        {t("tryAgain")}
      </BigButton>
    </main>
  );
}
