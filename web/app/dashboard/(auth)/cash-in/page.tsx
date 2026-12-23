"use client";

import { useCallback, useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { ChevronLeftIcon, ChevronRightIcon, RefreshCwIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar } from "@/components/debts/debts-ui";
import { CashierCard, HandoverResult, ReceivedList, clock } from "@/components/cash-in/cash-in-ui";
import { CashIn, cashierName, type CashRecord, type CashToday } from "@/lib/cash-in";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";

// The control person's page. Always open (no waiting for the owner): he picks
// a cashier, writes the bonos sold (one line per kind: name, how many, birr if
// known) and the CASH he counted, and taps "I received it". Only then is the
// system's amount shown. Telebirr, CBE and the rest are never shown.
export default function CashInPage() {
  const [data, setData] = useState<CashToday | null>(null);
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<CashRecord | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await CashIn.today());
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Now, then every 30 seconds (new cash payments come in).
    const first = setTimeout(load, 0);
    const id = setInterval(load, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load]);

  const cashiers = data?.cashiers ?? [];
  // The control person gets no amounts before he counts (cash = null); the owner does.
  const showsCash = cashiers.length > 0 && cashiers.every((c) => c.cash != null);
  const total = cashiers.reduce((s, c) => s + (c.cash ?? 0), 0);
  const chosen = cashiers.find((c) => c.cashier_id === picked) ?? null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Cash in" description="Choose a cashier. Write the bono and the cash you received." />

      {loading && !data ? (
        <div className="space-y-3">
          <Skeleton className="h-24 rounded-card" />
          <Skeleton className="h-56 rounded-card" />
        </div>
      ) : chosen ? (
        <div className="space-y-3">
          <Button variant="ghost" className="h-11 px-3" onClick={() => setPicked(null)}>
            <ChevronLeftIcon />
            All cashiers
          </Button>
          <ul>
            <CashierCard
              key={chosen.cashier_id}
              row={chosen}
              onSaved={(r) => {
                setResult(r);
                setPicked(null);
                load();
              }}
            />
          </ul>
        </div>
      ) : (
        <>
          {showsCash && (
            <div className="rounded-card bg-success/10 p-5">
              <p className="text-sm text-muted-foreground">All cash still to take</p>
              <p className="text-[32px] leading-tight font-semibold text-success tabular-nums">{formatETB(total)}</p>
            </div>
          )}
          {cashiers.length ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {cashiers.map((c) => {
                const name = cashierName(c.cashier_id, c.name);
                return (
                  <li key={c.cashier_id}>
                    <button
                      type="button"
                      onClick={() => setPicked(c.cashier_id)}
                      className="flex w-full items-center gap-3 rounded-card bg-card p-4 text-left shadow-sm transition-colors hover:bg-muted/50">
                      <Avatar id={c.cashier_id} name={name} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-lg font-semibold">{name}</span>
                        <span className="block text-sm text-muted-foreground">
                          {c.last_handover
                            ? t("last taken {time}", { time: clock(c.last_handover) })
                            : t("{n} cash payments", { n: c.payments })}
                        </span>
                      </span>
                      {c.cash != null && (
                        <span className="font-semibold tabular-nums">{formatETB(c.cash)}</span>
                      )}
                      <ChevronRightIcon className="size-5 text-muted-foreground" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="space-y-3 rounded-card bg-muted/60 p-5 text-center text-muted-foreground">
              <p>No cashiers yet. The owner adds cashiers in Staff.</p>
              <Button variant="outline" onClick={() => { setLoading(true); load(); }}>
                <RefreshCwIcon />
                Look again
              </Button>
            </div>
          )}
        </>
      )}

      {data && data.received.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">Taken today</h2>
          <ReceivedList rows={data.received} empty="Nothing taken yet." />
        </section>
      )}

      <HandoverResult record={result} onClose={() => setResult(null)} />
    </div>
  );
}
