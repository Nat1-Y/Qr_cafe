"use client";

import { useCallback, useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { Loader2 } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { DateFilterBar, type DateRange } from "@/components/date-filter-bar";
import { ReceivedList, clock } from "@/components/cash-in/cash-in-ui";
import { CashIn, cashierName, type CashHistory, type CashToday } from "@/lib/cash-in";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// Owner: Settings → Cash in. Turn the switch on after closing so the control
// person can see each cashier's cash and take it. It turns off by itself when
// all cash is taken (or after 12 hours). Below: every handover and any money short.
export default function CashInSettingsPage() {
  const [today, setToday] = useState<CashToday | null>(null);
  const [saving, setSaving] = useState(false);
  const [range, setRange] = useState<DateRange | null>(null);
  // The list with the days it is for, so old days never show under new ones.
  const [history, setHistory] = useState<{ key: string; data: CashHistory } | null>(null);
  const rangeKey = range ? `${range.from ?? ""}|${range.to ?? ""}` : "";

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

  useEffect(() => {
    if (!range) return;
    let live = true;
    const key = `${range.from ?? ""}|${range.to ?? ""}`;
    CashIn.history(range.from, range.to)
      .then((data) => live && setHistory({ key, data }))
      .catch((e) => live && toast.error(friendlyError(e)));
    return () => {
      live = false;
    };
  }, [range, today?.received.length]);

  async function flip(on: boolean) {
    setSaving(true);
    try {
      await CashIn.setSwitch(on);
      toast.success(on ? "The control person can see the cash now." : "Closed.");
      await loadToday();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  const on = !!today?.switch.on;
  const waiting = today?.cashiers ?? [];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Cash in" description="The control person takes the cash from the cashiers after closing." />

      {!today ? (
        <Skeleton className="h-28 rounded-card" />
      ) : (
        <label
          htmlFor="cash-switch"
          className={cn(
            "flex cursor-pointer items-center gap-4 rounded-card p-5 shadow-sm",
            on ? "bg-success/10" : "bg-card",
          )}>
          <span className="min-w-0 flex-1 space-y-1">
            <span className="block text-lg font-semibold">Control person can see the cash</span>
            <span className="block text-sm text-muted-foreground">
              {on
                ? t("On since {time}. It turns off by itself when all cash is taken.", {
                    time: today.switch.on_at ? clock(today.switch.on_at) : "",
                  })
                : "Turn this on after closing. Only cash is shown, never telebirr or the bank."}
            </span>
          </span>
          {saving && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
          <Switch id="cash-switch" checked={on} disabled={saving} onCheckedChange={flip} />
        </label>
      )}

      {today?.switch.start_at && (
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

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Cash taken</h2>
        <DateFilterBar inline onChange={setRange} />
        {!history || history.key !== rangeKey ? (
          <Skeleton className="h-40 rounded-card" />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Total label="System" amount={history.data.system_cash} />
              <Total label="Received" amount={history.data.received} />
              <Total
                label={history.data.difference < 0 ? "Short" : "Difference"}
                amount={Math.abs(history.data.difference)}
                tone={history.data.difference < 0 ? "bad" : history.data.difference > 0 ? "good" : undefined}
              />
            </div>
            <ReceivedList rows={history.data.records} empty="No cash taken on these days." showDay />
          </>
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
