"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import {
  BanknoteIcon,
  CalculatorIcon,
  ChevronDownIcon,
  DownloadIcon,
  InfoIcon,
  PrinterIcon,
  TrendingDownIcon,
  TrendingUpIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { DateFilterBar, type DateRange } from "@/components/date-filter-bar";
import { downloadProfitCsv, longDay, printProfit, shownDays } from "@/components/reports/profit-print";
import { Profit, type CostLine, type DayProfit, type ProfitReport } from "@/lib/profit";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

/** "28%" — at most 2 decimals, no trailing zeros. */
const pct = (n: number) => `${Math.round(n * 100) / 100}%`;
const shareOf = (part: number, whole: number) => (whole > 0 ? pct((part / whole) * 100) : "0%");

// Profit: for the chosen days, paid sales minus the cost percents (and any
// expenses written down by hand). Same picture as the owner's paper:
// sales on top, each cost with its percent, profit at the bottom.
export default function ProfitPage() {
  const [range, setRange] = useState<DateRange>({});
  const [label, setLabel] = useState("Today");
  const [report, setReport] = useState<ProfitReport | null>(null);
  // Which load failed ("from|to|try"), so a new choice starts clean.
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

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
        toast.error(friendlyError(e, "Couldn't load the profit. Please try again."));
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
  const costs = t ? t.percent_costs + t.written_expenses : 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <PageHeader
        title="Profit"
        description="Your sales minus your costs."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" asChild>
              <Link href="/dashboard/expenses/percents">
                <CalculatorIcon />
                Cost percents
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
        onChange={(r, meta) => {
          setRange(r);
          setLabel(meta.label);
        }}
      />

      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        <StoreStat label="Sales (paid)" value={t ? formatETB(t.sales) : "…"} icon={TrendingUpIcon} tone={tones.sky} />
        <StoreStat
          label={t && t.sales > 0 ? `Costs · ${shareOf(costs, t.sales)} of sales` : "Costs"}
          value={t ? formatETB(costs) : "…"}
          icon={TrendingDownIcon}
          tone={tones.peach}
        />
        <StoreStat
          label="Your profit"
          value={t ? formatETB(t.profit) : "…"}
          icon={BanknoteIcon}
          tone={t && t.profit < 0 ? tones.rose : tones.mint}
        />
      </div>

      {failed && !ready ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-10 text-center shadow-soft">
          <p className="font-semibold">We couldn&apos;t load the profit.</p>
          <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : !ready || !t ? (
        <Skeleton className="h-96 rounded-card" />
      ) : (
        <>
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
              {formatETB(t.unpaid)} of orders are not paid yet. They are not counted. They count when they are paid.
            </Note>
          )}

          {days.length > 1 && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <h2 className="text-lg font-semibold">Day by day</h2>
                {t.days_with_sales > 0 && (
                  <p className="text-sm text-muted-foreground">
                    Average {formatETB(t.average_profit)} a day
                    {t.best_day && (
                      <>
                        {" · "}Best day {longDay(t.best_day.date)}:{" "}
                        <b className={tones.mint.ink}>{formatETB(t.best_day.profit)}</b>
                      </>
                    )}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                {days.map((d) => (
                  <DayRow key={d.date} day={d} best={t.best_day?.date === d.date} />
                ))}
              </div>
            </section>
          )}

          <p className="text-center text-xs text-muted-foreground">
            Sales are orders that are paid and not cancelled. Costs are{" "}
            <Link href="/dashboard/expenses/percents" className="font-medium text-primary underline-offset-2 hover:underline">
              your percents
            </Link>
            , taken from each day&apos;s sales
            {t.written_expenses > 0 && (
              <>
                , and the money you wrote down in{" "}
                <Link href="/dashboard/expenses" className="font-medium text-primary underline-offset-2 hover:underline">
                  Expenses
                </Link>
              </>
            )}
            .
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

/** Sales on top, each cost with its percent, profit at the bottom. */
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
  /** Inside a day row: no card of its own. */
  flat?: boolean;
}) {
  const shown = costs.filter((c) => c.percent > 0 || c.amount > 0);
  const loss = profit < 0;

  return (
    <div className={cn(!flat && "rounded-card bg-card p-5 shadow-soft sm:p-7")}>
      {!flat && (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <div>
            <p className="text-sm font-medium text-muted-foreground">Sales · {title}</p>
            <p className="text-4xl leading-tight font-bold tracking-tight text-primary tabular-nums sm:text-5xl">
              {formatETB(sales)}
            </p>
          </div>
          <p className="pb-1 text-sm text-muted-foreground">
            {orders} paid {orders === 1 ? "order" : "orders"}
          </p>
        </div>
      )}

      <div className={cn(!flat && "mt-6")}>
        <div className="flex justify-between border-b border-border/70 pb-2 text-sm font-semibold text-muted-foreground">
          <span>Cost</span>
          <span>Amount</span>
        </div>
        {shown.length === 0 && written === 0 ? (
          <p className="py-3 text-sm text-muted-foreground">No costs set.</p>
        ) : (
          <ul>
            {shown.map((c) => (
              <li key={c.id || c.name} className="flex items-center justify-between gap-3 border-b border-border/50 py-3">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate">{c.name}</span>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", tones.peach.tile, tones.peach.ink)}>
                    {pct(c.percent)}
                  </span>
                </span>
                <span className="shrink-0 font-medium tabular-nums">− {formatETB(c.amount)}</span>
              </li>
            ))}
            {written > 0 && (
              <li className="flex items-center justify-between gap-3 border-b border-border/50 py-3">
                <span className="min-w-0 truncate">Other money spent (written down)</span>
                <span className="shrink-0 font-medium tabular-nums">− {formatETB(written)}</span>
              </li>
            )}
          </ul>
        )}
      </div>

      <div
        className={cn(
          "mt-4 flex flex-wrap items-center justify-between gap-2 rounded-card px-4 py-4 sm:px-5",
          loss ? tones.rose.tile : tones.mint.tile,
        )}>
        <div>
          <p className={cn("text-sm font-semibold", loss ? tones.rose.ink : tones.mint.ink)}>
            {loss ? "Loss" : "Your profit"}
          </p>
          {sales > 0 && (
            <p className="text-xs text-muted-foreground">{shareOf(Math.max(profit, 0), sales)} of sales</p>
          )}
        </div>
        <p
          className={cn(
            "font-bold tabular-nums",
            flat ? "text-2xl" : "text-3xl sm:text-4xl",
            loss ? tones.rose.ink : tones.mint.ink,
          )}>
          {formatETB(profit)}
        </p>
      </div>
    </div>
  );
}

function DayRow({ day: d, best }: { day: DayProfit; best: boolean }) {
  const [open, setOpen] = useState(false);
  const empty = d.sales === 0 && d.written_expenses === 0;
  const loss = d.profit < 0;

  return (
    <div className="rounded-card bg-card shadow-soft">
      <button
        type="button"
        disabled={empty}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left outline-none focus-visible:ring-4 focus-visible:ring-ring rounded-card sm:px-5">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-semibold">
            {longDay(d.date)}
            {best && (
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold text-white", tones.mint.bold)}>Best day</span>
            )}
          </p>
          <p className="text-sm text-muted-foreground tabular-nums">
            {empty ? "No sales" : `Sales ${formatETB(d.sales)} · costs ${formatETB(d.percent_costs + d.written_expenses)}`}
          </p>
        </div>
        {!empty && (
          <>
            <p className={cn("shrink-0 text-lg font-bold tabular-nums", loss ? tones.rose.ink : tones.mint.ink)}>
              {formatETB(d.profit)}
            </p>
            <ChevronDownIcon
              className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
            />
          </>
        )}
      </button>
      {open && (
        <div className="px-4 pb-4 sm:px-5">
          <Breakdown
            flat
            sales={d.sales}
            orders={d.orders}
            costs={d.costs}
            written={d.written_expenses}
            profit={d.profit}
          />
        </div>
      )}
    </div>
  );
}
