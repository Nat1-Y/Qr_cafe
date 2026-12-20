"use client";

import { useCallback, useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { Loader2, PlusIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { clock } from "@/components/cash-in/cash-in-ui";
import { moneyText } from "@/components/waiter-wallet/wallet-ui";
import { CashIn, type MyExpenses } from "@/lib/cash-in";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";

// The control person writes the small things he pays for (broker, nails, …).
// Two boxes and one button. Each one goes to the owner's Expenses and rings
// the owner's bell.
export default function CashInExpensesPage() {
  const [what, setWhat] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [list, setList] = useState<MyExpenses | null>(null);

  const load = useCallback(async () => {
    try {
      setList(await CashIn.myExpenses());
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    return () => clearTimeout(first);
  }, [load]);

  const value = amount.trim() === "" ? 0 : Number(amount);
  const ready = what.trim() !== "" && value > 0;

  async function save() {
    if (!ready) return;
    setSaving(true);
    try {
      await CashIn.addExpense({ what: what.trim(), amount: value });
      toast.success(t("Saved: {amount}", { amount: formatETB(value) }));
      setWhat("");
      setAmount("");
      await load();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader title="Expenses" description="Write each small thing you pay for. The owner sees it at once." />

      <form
        className="space-y-4 rounded-card bg-card p-5 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}>
        <div className="space-y-1.5">
          <label htmlFor="exp-what" className="text-sm font-medium">
            What for?
          </label>
          <Input
            id="exp-what"
            value={what}
            maxLength={200}
            autoComplete="off"
            placeholder="Example: broker, nails"
            onChange={(e) => setWhat(e.target.value)}
            className="h-12 text-lg"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="exp-amount" className="text-sm font-medium">
            How much?
          </label>
          <div className="relative">
            <Input
              id="exp-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(moneyText(e.target.value))}
              className="h-12 pr-14 text-xl font-semibold tabular-nums"
            />
            <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-sm font-medium text-muted-foreground">
              ETB
            </span>
          </div>
        </div>
        <Button type="submit" className="h-12 w-full text-base" disabled={!ready || saving}>
          {saving ? <Loader2 className="animate-spin" /> : <PlusIcon />}
          Save
        </Button>
      </form>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold">Today</h2>
          {list && <p className="font-semibold tabular-nums">{formatETB(list.total)}</p>}
        </div>
        {!list ? (
          <Skeleton className="h-24 rounded-card" />
        ) : list.expenses.length === 0 ? (
          <p className="rounded-card bg-muted/60 p-4 text-sm text-muted-foreground">Nothing written today.</p>
        ) : (
          <ul className="space-y-2">
            {list.expenses.map((x) => (
              <li key={x.id} className="flex items-baseline justify-between gap-3 rounded-card bg-muted/50 p-4">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{x.what}</span>
                  <span className="block text-sm text-muted-foreground">{clock(x.at)}</span>
                </span>
                <span className="font-semibold tabular-nums">{formatETB(x.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
