"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { ChevronRightIcon, Loader2 } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { clock } from "@/components/cash-in/cash-in-ui";
import { CashIn, cashierName, type CashToday } from "@/lib/cash-in";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// Owner: Settings → Cash in. Turn the switch on after closing so the control
// person can see each cashier's cash and take it. It turns off by itself when
// all cash is taken (or after 12 hours). Every handover, money short and
// expense he wrote is on the Control person page (also for the F&B manager).
export default function CashInSettingsPage() {
  const [today, setToday] = useState<CashToday | null>(null);
  const [saving, setSaving] = useState(false);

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
