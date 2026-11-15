"use client";

import { BellRingIcon, CheckIcon, ChefHatIcon, ClipboardCheckIcon, InfoIcon, PlusIcon, ReceiptTextIcon, UtensilsIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatETB } from "@/lib/format";
import { stageLabelKey, useI18n, type MessageKey } from "@/lib/customer/i18n";
import type { GuestOrder, GuestStage, GuestTable, Landing, PaymentOption } from "@/lib/customer/types";
import { BigButton } from "./bits";
import { GuestHeader } from "./GuestHeader";
import { GuestNytCard } from "@/components/brand/nyt-promo";
import { BillSummary } from "./OrderSummary";

const STEPS: Array<{ stage: Exclude<GuestStage, "cancelled">; key: MessageKey; Icon: typeof ChefHatIcon }> = [
  { stage: "sent", key: "stepReceived", Icon: ClipboardCheckIcon },
  { stage: "in_kitchen", key: "stepPreparing", Icon: ChefHatIcon },
  { stage: "served", key: "stepServed", Icon: UtensilsIcon },
];

/** Three plain steps, top to bottom, with the current one clearly marked. */
function Progress({ order }: { order: GuestOrder }) {
  const { t } = useI18n();
  const reached = STEPS.findIndex((s) => s.stage === order.stage);
  return (
    <ol aria-label={t(stageLabelKey(order.stage))}>
      {STEPS.map((step, i) => {
        const done = i < reached || (i === reached && order.stage === "served");
        const current = i === reached && !done;
        const last = i === STEPS.length - 1;
        return (
          <li key={step.stage} className="flex gap-3" aria-current={current ? "step" : undefined}>
            <div className="flex flex-col items-center">
              <span
                className={cn(
                  "relative flex size-9 shrink-0 items-center justify-center rounded-full transition-colors duration-300 motion-reduce:transition-none",
                  done && "bg-success text-success-foreground",
                  current && "bg-primary text-primary-foreground",
                  !done && !current && "bg-secondary text-muted-foreground",
                )}>
                {done ? <CheckIcon className="size-4" strokeWidth={3} aria-hidden /> : <step.Icon className="size-4" aria-hidden />}
                {current ? (
                  <span aria-hidden className="absolute -inset-1 rounded-full ring-2 ring-primary/30 motion-safe:animate-pulse" />
                ) : null}
              </span>
              {!last ? <span aria-hidden className={cn("my-1 w-px flex-1", i < reached ? "bg-success" : "bg-border")} style={{ minHeight: 14 }} /> : null}
            </div>
            <div className={cn("flex min-h-9 flex-1 items-center justify-between gap-2", !last && "pb-3")}>
              <span className={cn("text-[0.9375rem]", done || current ? "font-medium text-foreground" : "text-muted-foreground")}>{t(step.key)}</span>
              {current ? (
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">{t("stepNow")}</span>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function PaidLine({ order, instructions }: { order: GuestOrder; instructions: string | null }) {
  const { t } = useI18n();
  if (order.stage === "cancelled") return null;
  if (order.paid) {
    return (
      <p className="flex items-center gap-2 rounded-xl bg-success-soft px-3.5 py-2.5 text-sm font-medium text-success">
        <CheckIcon className="size-4" strokeWidth={3} aria-hidden />
        {t("paid")}
      </p>
    );
  }
  return (
    <p className="flex items-start gap-2 rounded-xl bg-secondary/70 px-3.5 py-2.5 text-[0.8125rem] text-muted-foreground">
      <ReceiptTextIcon className="mt-px size-4 shrink-0" aria-hidden />
      {instructions ?? t("payAtCounter")}
    </p>
  );
}

function Items({ order, showPrices }: { order: GuestOrder; showPrices: boolean }) {
  const { t } = useI18n();
  return (
    <div>
      <ul className="divide-y divide-border">
        {order.items.map((it, i) => (
          <li key={`${it.name}-${i}`} className="flex items-start justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-[0.9375rem] text-foreground [overflow-wrap:anywhere]">
                <span className="mr-1 font-medium text-muted-foreground tabular-nums">{it.quantity}×</span>
                {it.name}
              </p>
              {it.note ? <p className="text-[0.8125rem] text-muted-foreground [overflow-wrap:anywhere]">“{it.note}”</p> : null}
            </div>
            {showPrices ? <span className="shrink-0 text-sm text-foreground tabular-nums">{formatETB(it.subtotal)}</span> : null}
          </li>
        ))}
      </ul>
      {showPrices ? (
        <div className="flex items-baseline justify-between border-t border-border pt-3">
          <span className="text-[0.9375rem] font-medium text-foreground">{t("total")}</span>
          <span className="text-lg font-semibold tracking-tight text-foreground tabular-nums">{formatETB(order.total)}</span>
        </div>
      ) : null}
    </div>
  );
}

/** The order the guest cares about right now: its number, progress, and what's in it. */
function MainOrder({
  order,
  celebrate,
  showPrices,
  payInstructions,
}: {
  order: GuestOrder;
  celebrate: "sent" | "added" | "paid" | null;
  showPrices: boolean;
  payInstructions: string | null;
}) {
  const { t } = useI18n();
  const cancelled = order.stage === "cancelled";
  return (
    <article className="space-y-5" aria-labelledby={`order-${order.id}`}>
      {celebrate ? (
        <div className="flex flex-col items-center gap-2 pt-1 text-center">
          <span className="mb-1 flex size-14 items-center justify-center rounded-full bg-success-soft text-success motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-500">
            <CheckIcon className="size-7" strokeWidth={2.5} aria-hidden />
          </span>
          <h1 className="text-[1.375rem] leading-tight font-semibold tracking-tight text-foreground motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:delay-200 motion-safe:duration-500 motion-safe:fill-mode-backwards">
            {celebrate === "added" ? t("addedTitle") : t("thanksTitle")}
          </h1>
          <p className="text-[0.9375rem] text-muted-foreground">
            {celebrate === "added" ? t("addedBody") : celebrate === "paid" ? t("paidSentBody") : t("sentBody")}
          </p>
        </div>
      ) : (
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{t("yourOrders")}</h1>
      )}

      <div className="overflow-hidden rounded-2xl bg-card shadow-soft">
        {/* Ticket stub: the number to show at the counter. */}
        <div className="flex items-end justify-between gap-4 border-b border-dashed border-border px-4 py-4">
          <div>
            <p className="text-[0.8125rem] text-muted-foreground">{t("yourNumber")}</p>
            <p id={`order-${order.id}`} className="text-[2.5rem] leading-none font-semibold tracking-tight text-foreground tabular-nums">
              {order.order_number ?? "—"}
            </p>
          </div>
          {order.table_number != null ? (
            <span className="rounded-full bg-secondary px-3 py-1 text-sm font-medium text-foreground tabular-nums">
              {t("table", { n: order.table_number })}
            </span>
          ) : null}
        </div>

        <div className="space-y-4 p-4">
          {cancelled ? (
            <p className="rounded-xl bg-destructive-soft px-3.5 py-2.5 text-sm font-medium text-destructive">{t("cancelled")}</p>
          ) : (
            <Progress order={order} />
          )}
          {order.waiting_for_staff && !cancelled ? (
            <p className="flex items-start gap-2 rounded-xl bg-info-soft px-3.5 py-2.5 text-sm font-medium text-info">
              <InfoIcon className="mt-px size-4 shrink-0" aria-hidden />
              {t("waitingStaff")}
            </p>
          ) : null}
          <Items order={order} showPrices={showPrices} />
          <PaidLine order={order} instructions={payInstructions} />
        </div>
      </div>
    </article>
  );
}

/** An earlier order, kept short. */
function EarlierOrder({ order, showPrices }: { order: GuestOrder; showPrices: boolean }) {
  const { t } = useI18n();
  const count = order.items.reduce((n, it) => n + it.quantity, 0);
  return (
    <li className="px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[0.9375rem] font-medium text-foreground">{t("orderNumber", { n: order.order_number ?? "—" })}</p>
        {order.stage !== "cancelled" ? (
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", order.paid ? "bg-success-soft text-success" : "bg-secondary text-muted-foreground")}>
            {order.paid ? t("paid") : t("notPaid")}
          </span>
        ) : null}
      </div>
      <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
        {t(stageLabelKey(order.stage))}
        {order.table_number != null ? ` · ${t("table", { n: order.table_number })}` : ""}
        {` · ${count === 1 ? t("itemCountOne") : t("itemCount", { n: count })}`}
        {showPrices ? ` · ${formatETB(order.total)}` : ""}
      </p>
    </li>
  );
}

export function OrdersView({
  landing,
  table,
  orders,
  celebrate,
  payInstructions,
  payOptions,
  onPay,
  onOrderMore,
  onAssist,
  assistSent,
  assistBusy,
}: {
  landing: Landing;
  table: GuestTable | null;
  orders: GuestOrder[];
  /** The order just sent or added to, to celebrate at the top. */
  celebrate: { id: string; kind: "sent" | "added" | "paid" } | null;
  payInstructions: string | null;
  payOptions: PaymentOption[];
  onPay: (order: GuestOrder, provider: string) => void;
  onOrderMore: () => void;
  onAssist: (type: "call_waiter" | "request_bill") => void;
  assistSent: "call_waiter" | "request_bill" | null;
  assistBusy: boolean;
}) {
  const { t } = useI18n();
  const main = (celebrate && orders.find((o) => o.id === celebrate.id)) || orders[0] || null;
  const earlier = orders.filter((o) => o.id !== main?.id);
  const unpaid = orders.filter((o) => !o.paid && o.stage !== "cancelled");
  const tableName = table ? t("table", { n: table.number }) : "";

  return (
    <div className="min-h-dvh pb-[calc(10rem+env(safe-area-inset-bottom))]">
      <GuestHeader landing={landing} table={table} />
      <main className="mx-auto max-w-lg space-y-5 px-4 pt-5">
        {/* The bill first, except right after sending: then "Thank you" leads. */}
        {celebrate ? null : <BillSummary orders={orders} showPrices={landing.options.show_prices} />}

        {main ? (
          <MainOrder
            order={main}
            celebrate={celebrate?.id === main.id ? celebrate.kind : null}
            showPrices={landing.options.show_prices}
            payInstructions={celebrate?.id === main.id ? payInstructions : null}
          />
        ) : null}

        {celebrate ? <BillSummary orders={orders} showPrices={landing.options.show_prices} /> : null}

        {payOptions.length > 1 && unpaid.length > 0 ? (
          <section className="space-y-3 rounded-2xl bg-card p-4 shadow-soft" aria-label={t("howToPay")}>
            <p className="text-[0.9375rem] font-semibold text-foreground">{t("howToPay")}</p>
            <div className="grid gap-2">
              {payOptions.map((p) => (
                <BigButton key={p.id} variant="secondary" size="lg" onClick={() => onPay(unpaid[0], p.id)}>
                  {p.name}
                </BigButton>
              ))}
            </div>
          </section>
        ) : null}

        {earlier.length > 0 ? (
          <section className="space-y-2.5">
            <h2 className="text-sm font-medium text-muted-foreground">{t("earlierOrders")}</h2>
            <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl bg-card shadow-soft">
              {earlier.map((o) => (
                <EarlierOrder key={o.id} order={o} showPrices={landing.options.show_prices} />
              ))}
            </ul>
          </section>
        ) : null}

        <GuestNytCard placement="guest-orders" className="mt-4" />
      </main>

      <div className="fixed inset-x-0 bottom-0 z-40 bg-background/90 backdrop-blur-md supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto max-w-lg space-y-2.5 px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          {assistSent ? (
            <p role="status" className="flex items-center gap-2 rounded-xl bg-success-soft px-3.5 py-2.5 text-sm font-medium text-success">
              <BellRingIcon className="size-4 shrink-0" aria-hidden />
              {assistSent === "call_waiter" ? t("waiterComing", { table: tableName }) : t("billComing", { table: tableName })}
            </p>
          ) : null}
          {table ? (
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" disabled={assistBusy} onClick={() => onAssist("call_waiter")} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-secondary px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0">
                <BellRingIcon aria-hidden />
                {t("callWaiter")}
              </button>
              {/* Nothing left to pay (e.g. paid online first): no bill to ask for. */}
              {unpaid.length > 0 ? (
                <button type="button" disabled={assistBusy} onClick={() => onAssist("request_bill")} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-secondary px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0">
                  <ReceiptTextIcon aria-hidden />
                  {t("askBill")}
                </button>
              ) : null}
            </div>
          ) : null}
          {landing.ordering.open ? (
            <BigButton onClick={onOrderMore}>
              <PlusIcon aria-hidden strokeWidth={2.5} />
              {t("orderMore")}
            </BigButton>
          ) : null}
        </div>
      </div>
    </div>
  );
}
