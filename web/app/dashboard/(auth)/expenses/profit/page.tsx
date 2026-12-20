"use client";

import { t as tx, tn } from "@/lib/i18n";
import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import {
  BanknoteIcon,
  CalculatorIcon,
  ChevronDownIcon,
  DownloadIcon,
  InfoIcon,
  PrinterIcon,
  TrendingDownIcon,
  TrendingUpIcon,
  WalletIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { DateFilterBar, type DateRange } from "@/components/date-filter-bar";
import { downloadProfitCsv, longDay, margin, printProfit, shownDays } from "@/components/reports/profit-print";
import { Profit, SERVER_TOO_OLD, isServerTooOld, type CostLine, type DayProfit, type ProfitReport } from "@/lib/profit";
import { getUser } from "@/lib/auth";
import { isAllAccessRole } from "@/lib/permissions";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { useIsClient } from "@/hooks/use-is-client";

/** "28%" — at most 2 decimals, no trailing zeros. */
const pct = (n: number) => `${Math.round(n * 100) / 100}%`;

const link = "font-medium text-primary underline-offset-2 hover:underline";

// Profit, for the owner only. For the chosen days (This month at first):
// total sales − expenses (the owner's percents) = profit, and the profit
// margin. Every day has its own line, like the owner's paper.
export default function ProfitPage() {
  const isClient = useIsClient();
  const isOwner = isClient && isAllAccessRole(getUser()?.role);

  if (!isClient) return <Skeleton className="mx-auto mt-2 h-96 max-w-5xl rounded-card" />;
  if (!isOwner) {
    return (
      <div className="mx-auto max-w-5xl space-y-6 pt-2">
        <PageHeader title="Profit" />
        <p className="rounded-card bg-card px-6 py-14 text-center text-muted-foreground shadow-soft">
          Only the owner can see profit.
        </p>
      </div>
    );
  }
  return <ProfitReportView />;
}

function ProfitReportView() {
  const [range, setRange] = useState<DateRange>({});
  const [label, setLabel] = useState("This month");
  const [report, setReport] = useState<ProfitReport | null>(null);
  const [retry, setRetry] = useState(0);
  // Which load failed ("from|to|try"), so a new choice starts clean.
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const [tooOld, setTooOld] = useState(false);

  const { from, to } = range;
  const failed = failedFor === `${from}|${to}|${retry}`;

  useEffect(() => {
    if (!from || !to) return;
    let live = true;
    Profit.report(from, to)
      .then((r) => live && setReport(r))
      .catch((e) => {
        if (!live) return;
        setFailedFor(`${from}|${to}|${retry}`);
        setTooOld(isServerTooOld(e));
        if (!isServerTooOld(e)) toast.error(friendlyError(e, "Couldn't load the profit. Please try again."));
      });
    // A newer choice wins over an answer that comes back late.
    return () => {
      live = false;
    };
  }, [from, to, retry]);

  // Old numbers stay hidden while the new days load.
  const ready = report && report.from === from && report.to === to ? report : null;
  const t = ready?.totals;
  const days = ready ? shownDays(ready).slice().reverse() : [];
  const expenses = t ? t.percent_costs + t.written_expenses : 0;
  const loss = !!t && t.profit < 0;

  return (
    <div className="mx-auto max-w-5xl space-y-6 pt-2">
      <PageHeader
        title="Profit"
        description="Total sales minus your expenses, for every day."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" asChild>
              <Link href="/dashboard/expenses/percents">
                <CalculatorIcon />
                Expense percents
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title="Print"
              disabled={!ready}
              onClick={() => ready && !printProfit(ready, label, "") && toast.error("Allow pop-ups to print.")}>
              <PrinterIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title="Download for Excel"
              disabled={!ready}
              onClick={() => ready && downloadProfitCsv(ready)}>
              <DownloadIcon />
            </Button>
          </div>
        }
      />

      <DateFilterBar
        inline
        defaultPreset="month"
        onChange={(r, meta) => {
          setRange(r);
          setLabel(meta.label);
        }}
      />

      {/* 1 Total sales → 2 Expenses → 3 Profit → 4 Profit margin */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StoreStat label="Total sales" value={t ? formatETB(t.sales) : "…"} icon={TrendingUpIcon} tone={tones.sky} />
        <StoreStat label="Expenses" value={t ? formatETB(expenses) : "…"} icon={TrendingDownIcon} tone={tones.peach} />
        <StoreStat
          label={loss ? "Loss" : "Profit"}
          value={t ? formatETB(t.profit) : "…"}
          icon={BanknoteIcon}
          tone={loss ? tones.rose : tones.mint}
        />
        <StoreStat
          label="Profit margin"
          value={t ? pct(margin(t.profit, t.sales)) : "…"}
          icon={WalletIcon}
          tone={loss ? tones.rose : tones.lilac}
        />
      </div>

      {failed && !ready ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-10 text-center shadow-soft">
          <p className="font-semibold">We couldn&apos;t load the profit.</p>
          {tooOld && <p className="max-w-md text-sm text-muted-foreground">{SERVER_TOO_OLD}</p>}
          <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : !ready || !t ? (
        <Skeleton className="h-96 rounded-card" />
      ) : (
        <>
          <section className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h2 className="text-lg font-semibold">Every day</h2>
              {t.days_with_sales > 0 && days.length > 1 && (
                <p className="text-sm text-muted-foreground">
                  {tx("Average profit {amount} a day", { amount: formatETB(t.average_profit) })}
                  {t.best_day && (
                    <>
                      {" · "}{tx("Best day {day}:", { day: longDay(t.best_day.date) })}{" "}
                      <b className={tones.mint.ink}>{formatETB(t.best_day.profit)}</b>
                    </>
                  )}
                </p>
              )}
            </div>
            <DaysTable days={days} totals={t} />
          </section>

          <Breakdown
            title={label}
            sales={t.sales}
            orders={t.orders}
            costs={t.costs}
            written={t.written_expenses}
            profit={t.profit}
          />

          {t.unpaid > 0 && (
            <Note>
              {formatETB(t.unpaid)} of orders are not paid yet. They are not in total sales. They count when they are
              paid.
            </Note>
          )}

          <p className="text-center text-xs text-muted-foreground">
            Total sales are orders that are paid and not cancelled. Expenses are{" "}
            <Link href="/dashboard/expenses/percents" className={link}>
              your percents
            </Link>
            , taken from each day&apos;s total sales
            {t.written_expenses > 0 && (
              <>
                , and the money you wrote down in{" "}
                <Link href="/dashboard/expenses" className={link}>
                  Expenses
                </Link>
              </>
            )}
            . Profit margin = profit ÷ total sales.
          </p>
        </>
      )}
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className={cn("flex items-start gap-2.5 rounded-card px-4 py-3 text-sm", tones.sun.tile)}>
      <InfoIcon className={cn("mt-0.5 size-4 shrink-0", tones.sun.ink)} />
      <span>{children}</span>
    </p>
  );
}

/** One line per day: total sales, expenses, profit, margin. Tap a day to see its expenses. */
function DaysTable({ days, totals: t }: { days: DayProfit[]; totals: ProfitReport["totals"] }) {
  const [open, setOpen] = useState<string | null>(null);
  const num = "px-3 py-3 text-right tabular-nums whitespace-nowrap";

  return (
    <div className="overflow-x-auto rounded-card bg-card shadow-soft">
      <table className="w-full min-w-[36rem] text-sm">
        <thead>
          <tr className="border-b border-border/70 text-muted-foreground">
            <th className="px-4 py-3 text-left font-semibold">Day</th>
            <th className="px-3 py-3 text-right font-semibold">Total sales</th>
            <th className="px-3 py-3 text-right font-semibold">Expenses</th>
            <th className="px-3 py-3 text-right font-semibold">Profit</th>
            <th className="px-3 py-3 text-right font-semibold">Margin</th>
            <th className="w-8" />
          </tr>
        </thead>
        <tbody>
          {days.map((d) => {
            const empty = d.sales === 0 && d.written_expenses === 0;
            const isOpen = open === d.date;
            const loss = d.profit < 0;
            return (
              <Fragment key={d.date}>
                <tr
                  className={cn(
                    "border-b border-border/40",
                    empty ? "text-muted-foreground" : "cursor-pointer hover:bg-primary/[0.03]",
                  )}
                  onClick={() => !empty && setOpen(isOpen ? null : d.date)}>
                  <td className="px-4 py-3 font-medium whitespace-nowrap">
                    {longDay(d.date)}
                    {t.best_day?.date === d.date && days.length > 1 && (
                      <span className={cn("ml-2 rounded-full px-2 py-0.5 text-xs font-semibold text-white", tones.mint.bold)}>
                        Best
                      </span>
                    )}
                  </td>
                  {empty ? (
                    <td colSpan={4} className="px-3 py-3 text-right">
                      No sales
                    </td>
                  ) : (
                    <>
                      <td className={num}>{formatETB(d.sales)}</td>
                      <td className={num}>− {formatETB(d.percent_costs + d.written_expenses)}</td>
                      <td className={cn(num, "font-bold", loss ? tones.rose.ink : tones.mint.ink)}>{formatETB(d.profit)}</td>
                      <td className={num}>{pct(margin(d.profit, d.sales))}</td>
                    </>
                  )}
                  <td className="pr-3">
                    {!empty && (
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-label={`Show expenses for ${longDay(d.date)}`}
                        className="grid size-7 place-items-center rounded-full outline-none focus-visible:ring-4 focus-visible:ring-ring">
                        <ChevronDownIcon
                          className={cn("size-4 text-muted-foreground transition-transform", isOpen && "rotate-180")}
                        />
                      </button>
                    )}
                  </td>
                </tr>
                {isOpen && (
                  <tr className="border-b border-border/40 bg-primary/[0.02]">
                    <td colSpan={6} className="px-4 pt-1 pb-4">
                      <Breakdown
                        flat
                        sales={d.sales}
                        orders={d.orders}
                        costs={d.costs}
                        written={d.written_expenses}
                        profit={d.profit}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
        {days.length > 1 && (
          <tfoot>
            <tr className="font-bold">
              <td className="px-4 py-3">Total</td>
              <td className={num}>{formatETB(t.sales)}</td>
              <td className={num}>− {formatETB(t.percent_costs + t.written_expenses)}</td>
              <td className={cn(num, t.profit < 0 ? tones.rose.ink : tones.mint.ink)}>{formatETB(t.profit)}</td>
              <td className={num}>{pct(margin(t.profit, t.sales))}</td>
              <td />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** Like the owner's paper: total sales, each expense type with its amount, then profit and margin. */
function Breakdown({
  title,
  sales,
  orders,
  costs,
  written,
  profit,
  flat = false,
}: {
  title?: string;
  sales: number;
  orders: number;
  costs: CostLine[];
  written: number;
  profit: number;
  /** Inside a day line: no card of its own. */
  flat?: boolean;
}) {
  const shown = costs.filter((c) => c.percent > 0 || c.amount > 0);
  const totalExpenses = shown.reduce((s, c) => s + c.amount, 0) + written;
  const loss = profit < 0;
  const ink = loss ? tones.rose.ink : tones.mint.ink;

  return (
    <div className={cn(!flat && "rounded-card bg-card p-5 shadow-soft sm:p-7")}>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <p className="text-sm font-medium text-muted-foreground">Total sales{title ? ` · ${title}` : ""}</p>
          <p
            className={cn(
              "leading-tight font-bold tracking-tight text-primary tabular-nums",
              flat ? "text-2xl" : "text-4xl sm:text-5xl",
            )}>
            {formatETB(sales)}
          </p>
        </div>
        <p className="pb-1 text-sm text-muted-foreground">
          {tn(orders, "{n} paid order", "{n} paid orders")}
        </p>
      </div>

      <div className="mt-5">
        <div className="flex justify-between border-b border-border/70 pb-2 text-sm font-semibold text-muted-foreground">
          <span>Expense type</span>
          <span>Amount</span>
        </div>
        {shown.length === 0 && written === 0 ? (
          <p className="py-3 text-sm text-muted-foreground">No expenses set.</p>
        ) : (
          <ul>
            {shown.map((c) => (
              <li key={c.id || c.name} className="flex items-center justify-between gap-3 border-b border-border/50 py-2.5">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate">{c.name}</span>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", tones.peach.tile, tones.peach.ink)}>
                    {pct(c.percent)}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">{formatETB(c.amount)}</span>
              </li>
            ))}
            {written > 0 && (
              <li className="flex items-center justify-between gap-3 border-b border-border/50 py-2.5">
                <span className="min-w-0 truncate">Other money spent (written down)</span>
                <span className="shrink-0 tabular-nums">{formatETB(written)}</span>
              </li>
            )}
            <li className="flex items-center justify-between gap-3 py-2.5 font-semibold">
              <span>Total expenses {sales > 0 && <span className="font-normal text-muted-foreground">({pct((totalExpenses / sales) * 100)})</span>}</span>
              <span className="tabular-nums">− {formatETB(totalExpenses)}</span>
            </li>
          </ul>
        )}
      </div>

      <div
        className={cn(
          "mt-3 grid grid-cols-2 gap-3 rounded-card px-4 py-4 sm:px-5",
          loss ? tones.rose.tile : tones.mint.tile,
        )}>
        <div>
          <p className={cn("text-sm font-semibold", ink)}>{loss ? "Loss" : "Profit"}</p>
          <p className={cn("font-bold tabular-nums", flat ? "text-xl" : "text-3xl sm:text-4xl", ink)}>{formatETB(profit)}</p>
        </div>
        <div className="text-right">
          <p className={cn("text-sm font-semibold", ink)}>Profit margin</p>
          <p className={cn("font-bold tabular-nums", flat ? "text-xl" : "text-3xl sm:text-4xl", ink)}>
            {pct(margin(profit, sales))}
          </p>
        </div>
      </div>
    </div>
  );
}
