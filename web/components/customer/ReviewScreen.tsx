"use client";

import { useState } from "react";
import { AlertCircleIcon, LockIcon, MessageSquareTextIcon, PlusIcon, ReceiptTextIcon, SendIcon, ShieldCheckIcon } from "@/components/icons";
import { Textarea } from "@/components/ui/textarea";
import { formatETB } from "@/lib/format";
import { useI18n } from "@/lib/customer/i18n";
import type { CartLine } from "@/lib/ordering/cart";
import type { GuestTable, Landing, PaymentOption } from "@/lib/customer/types";
import { cn } from "@/lib/utils";
import { BigButton, QuantityControl } from "./bits";
import { GuestHeader } from "./GuestHeader";

/**
 * Step 3: one calm page that says exactly what will happen — these items, to
 * this table — and one "Pay" button. Guests always pay before the order goes
 * in: nothing reaches the kitchen until the payment has gone through. When
 * the café takes more than one way of paying (Chapa, EthSwitch), the guest
 * picks one here.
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
  payOptions,
  provider,
  onProvider,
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
  /** The ways to pay; a choice is shown when there are several. */
  payOptions: PaymentOption[];
  provider: string | null;
  onProvider: (id: string) => void;
  /** e.g. "Payment cancelled. Nothing was ordered." */
  notice?: string | null;
}) {
  const { t } = useI18n();
  const showPrices = landing.options.show_prices;
  // Testing option: order now, pay the cashier.
  const atCounter = provider === "counter";
  const [noteOpen, setNoteOpen] = useState(orderNote.length > 0);

  return (
    <div className="min-h-dvh pb-[calc(7rem+env(safe-area-inset-bottom))]">
      <GuestHeader landing={landing} table={null} onBack={onBack} />

      <main className="mx-auto max-w-lg space-y-5 px-4 pt-5">
        <h1 className="pt-1 text-xl font-semibold tracking-tight text-foreground">{t("reviewTitle")}</h1>

        {notice ? (
          <p role="alert" className="flex items-start gap-2.5 rounded-xl bg-warning-soft px-4 py-3 text-sm font-medium text-warning">
            <AlertCircleIcon className="mt-px size-4 shrink-0" aria-hidden />
            {notice}
          </p>
        ) : null}

        <section className="flex items-center justify-between gap-4 rounded-2xl bg-card px-4 py-3.5 shadow-soft">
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
            className="h-10 shrink-0 rounded-full bg-secondary px-4 text-sm font-medium text-primary transition-colors hover:bg-muted focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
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
            <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl bg-card shadow-soft">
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

            <section className="space-y-2 rounded-2xl px-1 py-2">
              {showPrices ? (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[0.9375rem] font-medium text-foreground">{t("total")}</span>
                  <span className="text-xl font-semibold tracking-tight text-foreground tabular-nums">{formatETB(total)}</span>
                </div>
              ) : (
                <p className="text-sm text-body">{t("pricesHidden")}</p>
              )}
              <p className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
                {atCounter ? (
                  <ReceiptTextIcon className="size-4 shrink-0" aria-hidden />
                ) : (
                  <ShieldCheckIcon className="size-4 shrink-0" aria-hidden />
                )}
                {atCounter ? t("payLater") : t("payFirstNote")}
              </p>
            </section>

            {payOptions.length > 1 ? (
              <section className="space-y-2.5" aria-labelledby="pay-with">
                <h2 id="pay-with" className="text-[0.9375rem] font-semibold text-foreground">
                  {t("howToPay")}
                </h2>
                <div role="radiogroup" aria-labelledby="pay-with" className="grid gap-2">
                  {payOptions.map((o) => {
                    const on = provider === o.id;
                    return (
                      <button
                        key={o.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => onProvider(o.id)}
                        className={cn(
                          "flex min-h-14 items-center gap-3 rounded-2xl border bg-card px-4 text-left text-[0.9375rem] font-medium text-foreground shadow-soft transition-colors focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none",
                          on ? "border-primary ring-1 ring-primary" : "border-transparent hover:bg-muted",
                        )}>
                        <span
                          aria-hidden
                          className={cn(
                            "flex size-5 shrink-0 items-center justify-center rounded-full border-2",
                            on ? "border-primary" : "border-muted-foreground/40",
                          )}>
                          {on ? <span className="size-2.5 rounded-full bg-primary" /> : null}
                        </span>
                        {o.name}
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </>
        )}
      </main>

      {lines.length > 0 ? (
        <div className="glass fixed inset-x-0 bottom-0 z-40">
          <div className="mx-auto max-w-lg px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <BigButton onClick={onSend} disabled={sending || !provider} aria-busy={sending}>
              {sending ? (
                <span aria-hidden className="size-[1.125rem] animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
              ) : atCounter ? (
                <SendIcon aria-hidden />
              ) : (
                <LockIcon aria-hidden />
              )}
              {sending
                ? t("sending")
                : atCounter
                  ? t("sendOrder")
                  : landing.options.show_prices
                    ? t("payNow", { amount: formatETB(total) })
                    : t("payNow", { amount: "" }).trim()}
            </BigButton>
            {atCounter ? null : (
              <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                <ShieldCheckIcon className="size-3.5" aria-hidden />
                {t("securedOnline")}
                {provider ? <span>· {payOptions.find((o) => o.id === provider)?.name}</span> : null}
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
