"use client";

import { ChevronRightIcon, ReceiptTextIcon } from "@/components/icons";
import { formatETB } from "@/lib/format";
import { useI18n } from "@/lib/customer/i18n";
import type { GuestOrder } from "@/lib/customer/types";

/** Money for this visit: everything ordered (not cancelled), what's paid, what's left. */
export function billOf(orders: GuestOrder[]) {
  const live = orders.filter((o) => o.stage !== "cancelled");
  const total = live.reduce((sum, o) => sum + o.total, 0);
  const paid = live.filter((o) => o.paid).reduce((sum, o) => sum + o.total, 0);
  return { count: live.length, total, paid, due: total - paid };
}

/** "Your bill": total, paid and left to pay, at the top of the orders screen. */
export function BillSummary({ orders, showPrices }: { orders: GuestOrder[]; showPrices: boolean }) {
  const { t } = useI18n();
  const bill = billOf(orders);
  if (!showPrices || bill.count === 0) return null;
  return (
    <section aria-label={t("billTitle")} className="rounded-2xl bg-card p-4 shadow-soft">
      <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <ReceiptTextIcon className="size-4" aria-hidden />
        {t("billTitle")} · {bill.count === 1 ? t("ordersCountOne") : t("ordersCount", { n: bill.count })}
      </p>
      <div className="mt-3 flex items-end justify-between gap-3">
        <span className="text-[0.9375rem] text-foreground">{t("total")}</span>
        <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">{formatETB(bill.total)}</span>
      </div>
      {bill.paid > 0 ? (
        <div className="mt-2 flex items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground">{t("billPaid")}</span>
          <span className="font-medium text-success tabular-nums">{formatETB(bill.paid)}</span>
        </div>
      ) : null}
      <div className="mt-2 flex items-center justify-between gap-3 border-t border-border/70 pt-2 text-sm">
        <span className="text-muted-foreground">{t("billToPay")}</span>
        <span className={`font-semibold tabular-nums ${bill.due > 0 ? "text-destructive" : "text-success"}`}>{formatETB(bill.due)}</span>
      </div>
    </section>
  );
}

/**
 * On the menu, once something has been ordered: how many orders, the money,
 * and one tap back to them.
 */
export function MyOrdersCard({ orders, showPrices, onOpen }: { orders: GuestOrder[]; showPrices: boolean; onOpen: () => void }) {
  const { t } = useI18n();
  const bill = billOf(orders);
  if (bill.count === 0) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-2xl bg-card p-4 text-left shadow-soft transition-colors hover:bg-row-hover focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-primary">
        <ReceiptTextIcon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-semibold text-foreground">{t("yourOrders")}</span>
        <span className="block text-[0.8125rem] text-muted-foreground tabular-nums">
          {bill.count === 1 ? t("ordersCountOne") : t("ordersCount", { n: bill.count })}
          {showPrices ? ` · ${t("total")} ${formatETB(bill.total)}` : ""}
          {showPrices && bill.due > 0 && bill.paid > 0 ? ` · ${t("billToPay")} ${formatETB(bill.due)}` : ""}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-0.5 text-sm font-medium text-primary">
        {t("seeMyOrders")}
        <ChevronRightIcon className="size-4" aria-hidden />
      </span>
    </button>
  );
}
