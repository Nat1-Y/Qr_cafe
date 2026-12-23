"use client";

import { useCallback, useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { LockIcon, RefreshCwIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CashierCard, HandoverResult, ReceivedList, clock } from "@/components/cash-in/cash-in-ui";
import { CashIn, type CashRecord, type CashToday } from "@/lib/cash-in";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";

// The control person's page. At closing time the owner opens it (Settings →
// Cash in); then he sees each cashier, writes the bonos sold (one line per
// kind: name, how many, birr if known) and the CASH he
// counted, and taps "I received it". Only then is the system's amount shown.
// Telebirr, CBE and the rest are never shown.
export default function CashInPage() {
  const [data, setData] = useState<CashToday | null>(null);
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<CashRecord | null>(null);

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
    // Now, then every 30 seconds (while waiting for the owner).
    const first = setTimeout(load, 0);
    const id = setInterval(load, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load]);

  const open = !!data?.switch.on;
  const cashiers = data?.cashiers ?? [];
  // The control person gets no amounts before he counts (cash = null); the owner does.
  const showsCash = cashiers.length > 0 && cashiers.every((c) => c.cash != null);
  const total = cashiers.reduce((s, c) => s + (c.cash ?? 0), 0);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Cash in" description="Take the cash from each cashier and put it in the safe." />

      {loading && !data ? (
        <div className="space-y-3">
          <Skeleton className="h-24 rounded-card" />
          <Skeleton className="h-56 rounded-card" />
        </div>
      ) : !open ? (
        <div className="space-y-4 rounded-card bg-card p-8 text-center shadow-sm">
          <span className="mx-auto grid size-16 place-items-center rounded-full bg-muted text-muted-foreground">
            <LockIcon className="size-8" />
          </span>
          <div className="space-y-1">
            <p className="text-xl font-semibold">Waiting for the owner</p>
            <p className="text-muted-foreground">
              After closing, the owner opens today&apos;s cash. Then you will see each cashier&apos;s cash here.
            </p>
          </div>
          <Button variant="outline" onClick={() => { setLoading(true); load(); }}>
            <RefreshCwIcon />
            Look again
          </Button>
        </div>
      ) : (
        <>
          <div className="rounded-card bg-success/10 p-5">
            <p className="text-sm font-medium text-success">
              {t("Open since {time}", { time: data?.switch.on_at ? clock(data.switch.on_at) : "" })}
            </p>
            {showsCash ? (
              <>
                <p className="text-sm text-muted-foreground">All cash still to take</p>
                <p className="text-[32px] leading-tight font-semibold text-success tabular-nums">{formatETB(total)}</p>
              </>
            ) : cashiers.length > 0 ? (
              <p className="text-lg font-semibold">{t("{n} cashiers to take from", { n: cashiers.length })}</p>
            ) : null}
          </div>
          {cashiers.length ? (
            <ul className="space-y-4">
              {cashiers.map((c) => (
                <CashierCard
                  key={c.cashier_id}
                  row={c}
                  onSaved={(r) => {
                    setResult(r);
                    load();
                  }}
                />
              ))}
            </ul>
          ) : (
            <p className="rounded-card bg-muted/60 p-5 text-center text-muted-foreground">No cash to take now.</p>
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
