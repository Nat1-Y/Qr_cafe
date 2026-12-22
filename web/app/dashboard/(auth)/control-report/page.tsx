"use client";

import { useEffect, useState } from "react";

import { toast } from "@/lib/i18n/toast";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { DateFilterBar, type DateRange } from "@/components/date-filter-bar";
import { ControlExpenseList, ReceivedList } from "@/components/cash-in/cash-in-ui";
import { CashIn, type CashHistory, type ControlExpenses } from "@/lib/cash-in";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Report = { key: string; cash: CashHistory; spent: ControlExpenses };

// Owner and F&B manager: everything the control person wrote, in one place.
// The cash he took from each cashier (bono, received, system, short) and every
// expense he paid, with what it was before if he changed it.
export default function ControlReportPage() {
  const [range, setRange] = useState<DateRange | null>(null);
  // The lists with the days they are for, so old days never show under new ones.
  const [report, setReport] = useState<Report | null>(null);
  const rangeKey = range ? `${range.from ?? ""}|${range.to ?? ""}` : "";

  useEffect(() => {
    if (!range) return;
    let live = true;
    const key = `${range.from ?? ""}|${range.to ?? ""}`;
    const load = () =>
      Promise.all([CashIn.history(range.from, range.to), CashIn.controlExpenses(range.from, range.to)])
        .then(([cash, spent]) => live && setReport({ key, cash, spent }))
        .catch((e) => live && toast.error(friendlyError(e)));
    load();
    const id = setInterval(load, 30_000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [range]);

  const ready = report && report.key === rangeKey ? report : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Control person" description="The cash he took from the cashiers and the money he paid out." />
      <DateFilterBar inline onChange={setRange} />

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Cash taken</h2>
        {!ready ? (
          <Skeleton className="h-40 rounded-card" />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Total label="System" amount={ready.cash.system_cash} />
              <Total label="Received" amount={ready.cash.received} />
              <Total
                label={ready.cash.difference < 0 ? "Short" : "Difference"}
                amount={Math.abs(ready.cash.difference)}
                tone={ready.cash.difference < 0 ? "bad" : ready.cash.difference > 0 ? "good" : undefined}
              />
            </div>
            <ReceivedList rows={ready.cash.records} empty="No cash taken on these days." showDay />
          </>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold">Expenses he paid</h2>
          {ready && <p className="font-semibold tabular-nums">{formatETB(ready.spent.total)}</p>}
        </div>
        {!ready ? (
          <Skeleton className="h-24 rounded-card" />
        ) : (
          <ControlExpenseList rows={ready.spent.expenses} empty="No expenses on these days." />
        )}
      </section>
    </div>
  );
}

function Total({ label, amount, tone }: { label: string; amount: number; tone?: "good" | "bad" }) {
  return (
    <div
      className={cn(
        "rounded-card p-3",
        tone === "bad" ? "bg-destructive/10 text-destructive" : tone === "good" ? "bg-success/10 text-success" : "bg-muted/50",
      )}>
      <p className="text-xs font-medium opacity-80">{label}</p>
      <p className="font-semibold tabular-nums">{formatETB(amount)}</p>
    </div>
  );
}
