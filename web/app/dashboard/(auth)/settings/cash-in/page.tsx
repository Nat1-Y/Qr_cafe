"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { toast } from "@/lib/i18n/toast";
import { ChevronRightIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { CashIn, cashierName, type CashToday } from "@/lib/cash-in";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";

// Owner: Settings → Cash in. The control person's page is always open (no
// switch any more); here the owner sees the cash still with each cashier.
// Every handover, money short and expense he wrote is on the Control person
// page (also for the F&B manager).
export default function CashInSettingsPage() {
  const [today, setToday] = useState<CashToday | null>(null);

  const loadToday = useCallback(async () => {
    try {
      setToday(await CashIn.today());
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(loadToday, 0);
    const id = setInterval(loadToday, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [loadToday]);

  const waiting = (today?.cashiers ?? []).filter((c) => (c.cash ?? 0) > 0);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Cash in" description="The control person takes the cash from the cashiers after closing." />

      {!today ? (
        <Skeleton className="h-28 rounded-card" />
      ) : (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">Cash with cashiers now</h2>
          {waiting.length ? (
            <ul className="space-y-2">
              {waiting.map((c) => (
                <li key={c.cashier_id} className="flex items-baseline justify-between gap-3 rounded-card bg-muted/50 p-4">
                  <span className="min-w-0 truncate font-semibold">{cashierName(c.cashier_id, c.name)}</span>
                  <span className="font-semibold tabular-nums">{formatETB(c.cash ?? 0)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-card bg-muted/60 p-4 text-sm text-muted-foreground">No cash waiting. All of it is taken.</p>
          )}
        </section>
      )}

      <Link
        href="/dashboard/control-report"
        className="flex items-center gap-4 rounded-card bg-card p-5 shadow-sm transition-colors hover:bg-muted/50">
        <span className="min-w-0 flex-1 space-y-1">
          <span className="block text-lg font-semibold">Everything the control person wrote</span>
          <span className="block text-sm text-muted-foreground">Cash taken, bono, money short and expenses.</span>
        </span>
        <ChevronRightIcon className="size-5 text-muted-foreground" />
      </Link>
    </div>
  );
}
