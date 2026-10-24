"use client";

import type { ReactNode } from "react";
import { ArrowLeftIcon } from "lucide-react";
import { useI18n } from "@/lib/customer/i18n";
import type { GuestTable, Landing } from "@/lib/customer/types";
import { LanguageToggle } from "./bits";
import { CafeMark } from "./Welcome";

/** "Table 5 · Change": always shows where the order will go, one tap to fix it. */
export function TableButton({ table, onChange }: { table: GuestTable; onChange?: () => void }) {
  const { t } = useI18n();
  const name = t("table", { n: table.number });
  if (!onChange) {
    return <span className="text-sm text-muted-foreground">{name}</span>;
  }
  return (
    <button
      type="button"
      onClick={onChange}
      aria-label={`${name}. ${t("changeTable")}`}
      // The pill is slim; the invisible ::after makes the tap area 44px tall.
      className="relative inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-highlight/70 pr-2.5 pl-2.5 text-[0.8125rem] font-medium text-highlight-foreground transition-colors after:absolute after:-inset-y-2 after:inset-x-0 hover:bg-highlight focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
      <span className="truncate font-semibold">{name}</span>
      <span aria-hidden className="text-highlight-foreground/50">·</span>
      <span className="shrink-0">{t("change")}</span>
    </button>
  );
}

/** Slim sticky top bar for the menu, the order check and the tracker. */
export function GuestHeader({
  landing,
  table,
  onChangeTable,
  onBack,
  children,
}: {
  landing: Landing;
  table: GuestTable | null;
  onChangeTable?: () => void;
  /** Shows a "Back" button instead of the café's mark. */
  onBack?: () => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <header className="sticky top-0 z-30 border-b border-border/70 bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
      <div className="mx-auto flex min-h-14 max-w-lg items-center gap-2.5 px-4 py-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="-ml-1 inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full pr-3 pl-2 text-[0.9375rem] font-medium text-foreground transition-colors hover:bg-row-hover focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
            <ArrowLeftIcon className="size-5" aria-hidden />
            {t("back")}
          </button>
        ) : (
          <CafeMark landing={landing} size="sm" />
        )}
        <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
          {onBack ? null : <p className="max-w-full truncate text-[0.9375rem] leading-tight font-semibold text-foreground">{landing.cafe.name}</p>}
          {table ? <TableButton table={table} onChange={onChangeTable} /> : null}
        </div>
        <LanguageToggle />
      </div>
      {children}
    </header>
  );
}
