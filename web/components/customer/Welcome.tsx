"use client";

import { useState } from "react";
import Image from "next/image";
import { AlertCircleIcon, BookOpenIcon, CheckIcon, ClockIcon, PhoneIcon, QrCodeIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/customer/i18n";
import type { GuestTable, Landing } from "@/lib/customer/types";
import { BigButton, LanguageToggle, StepDots } from "./bits";

export function CafeMark({ landing, size = "lg" }: { landing: Pick<Landing, "cafe">; size?: "xl" | "lg" | "sm" }) {
  const [failed, setFailed] = useState(false);
  const box = size === "xl" ? "size-[6.5rem]" : size === "lg" ? "size-16" : "size-9";
  // An uploaded café logo wins; otherwise the house badge (public/brand).
  const uploaded = landing.cafe.logo_url && !failed ? landing.cafe.logo_url : null;
  return (
    <span className={cn("relative block shrink-0 overflow-hidden rounded-full bg-card shadow-md ring-2 ring-gold/60", box)}>
      <Image
        src={uploaded ?? "/brand/logo-256.png"}
        alt=""
        fill
        sizes={size === "xl" ? "104px" : size === "lg" ? "64px" : "36px"}
        unoptimized={!!uploaded}
        priority
        onError={() => setFailed(true)}
        className="object-cover"
      />
    </span>
  );
}

/**
 * Maroon brand band at the top of the first screen — the same look as the
 * printed QR card. The café's name stands alone (no "Welcome to …" wrapper).
 */
function Hero({ landing }: { landing: Landing }) {
  const { t } = useI18n();
  return (
    <header className="relative px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
      <div className="relative flex justify-end">
        <LanguageToggle />
      </div>

      <div className="relative mx-auto mt-1 flex max-w-md flex-col items-center text-center motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500">
        <CafeMark landing={landing} size="xl" />
        <h1
          lang="am"
          className="mt-5 font-[family-name:var(--font-ethiopic)] text-[2rem] leading-[1.15] font-bold tracking-tight text-maroon [overflow-wrap:anywhere]">
          {landing.cafe.name}
        </h1>
        <span aria-hidden className="mt-3.5 block h-1 w-10 rounded-full bg-gold" />
        <p className="mt-3.5 max-w-xs text-[0.9375rem] leading-relaxed text-muted-foreground">{landing.cafe.welcome_message || t("welcomeSub")}</p>
      </div>
    </header>
  );
}

function TableTile({ table, picked, onPick }: { table: GuestTable; picked: boolean; onPick: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={picked}
      aria-label={table.label ? `${t("table", { n: table.number })} · ${table.label}` : t("table", { n: table.number })}
      className={cn(
        "relative flex min-h-[5.25rem] flex-col items-center justify-start rounded-2xl px-2 pt-3.5 pb-3 text-center transition-[border-color,background-color,box-shadow,transform] outline-none focus-visible:ring-4 focus-visible:ring-ring active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100",
        picked
          ? "bg-card text-foreground shadow-soft ring-2 ring-primary"
          : "bg-card text-foreground shadow-soft hover:ring-1 hover:ring-primary/30",
      )}>
      {picked ? (
        <span aria-hidden className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <CheckIcon className="size-3" strokeWidth={3.5} />
        </span>
      ) : null}
      <span className="text-[0.6875rem] font-medium tracking-wider text-muted-foreground uppercase">{t("tableWord")}</span>
      <span className="mt-0.5 text-[1.75rem] leading-none font-semibold tracking-tight tabular-nums">{table.number}</span>
      {table.label ? <span className="mt-1.5 line-clamp-1 max-w-full text-xs text-muted-foreground [overflow-wrap:anywhere]">{table.label}</span> : null}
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

      <div className="mx-auto mt-9 max-w-md px-5">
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
            <div className="flex justify-center">
              <StepDots step={1} />
            </div>
            <h2 id="pick-table" className="mt-5 text-center text-xl font-semibold tracking-tight text-foreground">
              {t("pickTableTitle")}
            </h2>
            <p className="mt-1 text-center text-sm text-muted-foreground">{t("pickTableHint")}</p>

            {notice ? (
              <p role="alert" className="mt-4 flex items-start gap-2.5 rounded-xl bg-warning-soft px-4 py-3 text-sm font-medium text-warning">
                <AlertCircleIcon className="mt-px size-4 shrink-0" aria-hidden />
                {notice}
              </p>
            ) : null}

            <div className={cn("mt-6 grid gap-3", few ? "grid-cols-2" : "grid-cols-3")}>
              {landing.tables.map((table) => (
                <TableTile key={table.id} table={table} picked={table.id === pickedTableId} onPick={() => onPick(table)} />
              ))}
            </div>
          </section>
        )}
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
