"use client";

import { useState } from "react";
import { AlertCircleIcon, LockIcon, MessageSquareTextIcon, PlusIcon, ReceiptTextIcon, SendIcon, ShieldCheckIcon } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { formatETB } from "@/lib/format";
import { useI18n } from "@/lib/customer/i18n";
import type { CartLine } from "@/lib/ordering/cart";
import type { GuestTable, Landing } from "@/lib/customer/types";
import { BigButton, QuantityControl, StepDots } from "./bits";
import { GuestHeader } from "./GuestHeader";

/**
 * Step 3: one calm page that says exactly what will happen — these items, to
 * this table — and one "Send my order" button. Nothing is sent until the guest
 * presses it.
 */
export function ReviewScreen({
  landing,
  table,
  lines,
  total,
  orderNote,
  canAddNote,
  onOrderNote,
  onQty,
  onBack,
  onChangeTable,
  onSend,
  sending,
  payFirst = false,
  notice = null,
}: {
  landing: Landing;
  table: GuestTable;
  lines: CartLine[];
  total: number;
  orderNote: string;
  /** A message for the kitchen goes with a new order only. */
  canAddNote: boolean;
  onOrderNote: (note: string) => void;
  onQty: (key: string, qty: number) => void;
  onBack: () => void;
  onChangeTable: () => void;
  onSend: () => void;
  sending: boolean;
  /** Guests pay online before the order goes in. */
  payFirst?: boolean;
  /** e.g. "Payment cancelled. Nothing was ordered." */
  notice?: string | null;
}) {
  const { t } = useI18n();
  const showPrices = landing.options.show_prices;
  const [noteOpen, setNoteOpen] = useState(orderNote.length > 0);

  return (
    <div className="min-h-dvh pb-[calc(7rem+env(safe-area-inset-bottom))]">
      <GuestHeader landing={landing} table={null} onBack={onBack} />

      <main className="mx-auto max-w-lg space-y-5 px-4 pt-5">
        <div className="space-y-2.5">
          <StepDots step={3} />
          <h1 className="text-xl font-semibold tracking-tight text-foreground">{t("reviewTitle")}</h1>
        </div>

        {notice ? (
          <p role="alert" className="flex items-start gap-2.5 rounded-xl bg-warning-soft px-4 py-3 text-sm font-medium text-warning">
            <AlertCircleIcon className="mt-px size-4 shrink-0" aria-hidden />
            {notice}
          </p>
        ) : null}

        <section className="flex items-center justify-between gap-4 rounded-2xl bg-highlight/50 px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-[0.8125rem] text-muted-foreground">{t("bringTo")}</p>
            <p className="text-lg leading-tight font-semibold tracking-tight text-foreground">
              {t("table", { n: table.number })}
              {table.label ? <span className="font-normal text-muted-foreground"> · {table.label}</span> : null}
            </p>
          </div>
          <button
            type="button"
            onClick={onChangeTable}
            className="h-10 shrink-0 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-row-hover focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
            {t("change")}
          </button>
        </section>

        {lines.length === 0 ? (
          <div className="space-y-4 rounded-2xl border border-dashed border-border p-8 text-center">
            <p className="text-[0.9375rem] text-muted-foreground">{t("emptyOrder")}</p>
            <BigButton size="lg" onClick={onBack}>
              {t("backToMenu")}
            </BigButton>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              {lines.map((line) => (
                <li key={line.key} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.9375rem] leading-snug font-medium text-foreground [overflow-wrap:anywhere]">{line.name}</p>
                    {line.note ? <p className="mt-0.5 text-[0.8125rem] text-muted-foreground [overflow-wrap:anywhere]">“{line.note}”</p> : null}
                    {showPrices ? (
                      <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">{formatETB(line.unit_price * line.quantity)}</p>
                    ) : null}
                  </div>
                  <QuantityControl size="md" value={line.quantity} name={line.name} removable onChange={(n) => onQty(line.key, n)} className="w-[8.5rem] shrink-0" />
                </li>
              ))}
            </ul>

            <BigButton variant="secondary" size="lg" onClick={onBack}>
              <PlusIcon aria-hidden />
              {t("addMoreFood")}
            </BigButton>

            {canAddNote && landing.options.allow_notes ? (
              noteOpen ? (
                <div className="space-y-2">
                  <label htmlFor="order-note" className="text-sm font-medium text-foreground">
                    {t("orderNote")} <span className="font-normal text-muted-foreground">({t("noteHint")})</span>
                  </label>
                  <Textarea
                    id="order-note"
                    autoFocus
                    value={orderNote}
                    maxLength={200}
                    rows={3}
                    placeholder={t("orderNotePlaceholder")}
                    onChange={(e) => onOrderNote(e.target.value)}
                    className="min-h-20 resize-none rounded-xl text-[0.9375rem] md:text-[0.9375rem]"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setNoteOpen(true)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full px-1 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
                  <MessageSquareTextIcon className="size-4" aria-hidden />
                  {t("addOrderNote")}
                </button>
              )
            ) : null}

            <section className="space-y-2 rounded-2xl bg-secondary/70 p-4">
              {showPrices ? (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[0.9375rem] font-medium text-foreground">{t("total")}</span>
                  <span className="text-xl font-semibold tracking-tight text-foreground tabular-nums">{formatETB(total)}</span>
                </div>
              ) : (
                <p className="text-sm text-body">{t("pricesHidden")}</p>
              )}
              <p className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
                {payFirst ? <ShieldCheckIcon className="size-4 shrink-0" aria-hidden /> : <ReceiptTextIcon className="size-4 shrink-0" aria-hidden />}
                {payFirst ? t("payFirstNote") : t("payLater")}
              </p>
            </section>
          </>
        )}
      </main>

      {lines.length > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-background/90 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
          <div className="mx-auto max-w-lg px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <BigButton onClick={onSend} disabled={sending} aria-busy={sending}>
              {sending ? (
                <span aria-hidden className="size-[1.125rem] animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
              ) : payFirst ? (
                <LockIcon aria-hidden />
              ) : (
                <SendIcon aria-hidden />
              )}
              {sending
                ? t("sending")
                : payFirst
                  ? landing.options.show_prices
                    ? t("payNow", { amount: formatETB(total) })
                    : t("payNow", { amount: "" }).trim()
                  : t("sendOrder")}
            </BigButton>
            {payFirst ? (
              <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                <ShieldCheckIcon className="size-3.5" aria-hidden />
                {t("securedOnline")}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
