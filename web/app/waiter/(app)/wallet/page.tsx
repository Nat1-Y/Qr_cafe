"use client";

import { t } from "@/lib/i18n";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeftIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/segmented";
import { ItemLines, paidWhen } from "@/components/waiter-wallet/wallet-ui";
import { waiterServices as api } from "@/lib/waiter/api";
import { periodLabel, periodRange, type Period, type WalletDetail } from "@/lib/waiter-wallet";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";

/** My wallet: money I get for the items I sell, and what the owner paid me. */
export default function WaiterWalletPage() {
  const [period, setPeriod] = useState<Period>("today");
  const [data, setData] = useState<WalletDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    // The server knows the café's "today"; the first load uses it.
    const range = data ? periodRange(period, data.today) : {};
    api.wallet
      .mine(range)
      .then((r) => {
        if (!live) return;
        setData(r.data?.data ?? null);
        setError(null);
      })
      .catch((e) => live && setError(friendlyError(e, "Couldn't load your wallet. Please try again.")));
    return () => {
      live = false;
    };
    // `data` only gives today's date; loading again when it changes isn't needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, reload]);

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 md:p-8">
      <header className="flex items-center gap-2">
        <Button variant="ghost" size="icon-lg" asChild aria-label="Back" title="Back">
          <Link href="/waiter">
            <ArrowLeftIcon className="size-5" />
          </Link>
        </Button>
        <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em] sm:text-title">My wallet</h1>
      </header>

      {error && !data ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-12 text-center shadow-soft">
          <p className="font-semibold">{error}</p>
          <Button variant="outline" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <div className="space-y-4">
          <Skeleton className="h-36 rounded-card" />
          <Skeleton className="h-48 rounded-card" />
        </div>
      ) : (
        <>
          {/* The one big number */}
          <div className="rounded-card bg-[#0b7d86] p-6 text-white shadow-soft">
            <p className="text-sm font-medium text-white/80">In my wallet</p>
            <p className="text-[40px] leading-tight font-semibold tabular-nums">{formatETB(data.balance)}</p>
            <p className="mt-1 text-sm text-white/85">{t("+{amount} today · paid to me {amount2}", { amount: formatETB(data.earned_today), amount2: formatETB(data.paid_total) })}</p>
          </div>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">What I earned</h2>
              <Segmented<Period>
                aria-label="Which days"
                value={period}
                onChange={setPeriod}
                options={(["today", "week", "month"] as Period[]).map((p) => ({ value: p, label: periodLabel[p] }))}
              />
            </div>
            <ItemLines
              items={data.items}
              total={data.earned_in_range}
              empty="Nothing yet. Money comes in when the cashier marks your order as paid."
            />
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Paid to me</h2>
            {data.payouts.length === 0 ? (
              <p className="rounded-card bg-muted/60 p-4 text-sm text-muted-foreground">No payments yet.</p>
            ) : (
              <ul className="space-y-2">
                {data.payouts.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 rounded-card bg-card p-4 shadow-soft">
                    <div className="min-w-0">
                      <p className="font-medium">{paidWhen(p.paid_at)}</p>
                      {p.note && <p className="truncate text-sm text-muted-foreground">{p.note}</p>}
                    </div>
                    <p className="shrink-0 font-semibold tabular-nums">{formatETB(p.amount)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
