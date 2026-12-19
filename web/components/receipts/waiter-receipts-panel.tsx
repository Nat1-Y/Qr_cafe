"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BanknoteIcon, SendIcon, WalletIcon } from "@/components/icons";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { apiFetch } from "@/lib/api";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Waiter = { id: string; name: string };
type AccountTotal = { method: string; account: string; name: string; label: string; amount: number };
type Period = {
  key: string;
  label: string;
  date: string | null;
  cash: number;
  sent: number;
  left: number;
  accounts: AccountTotal[];
};

const ALL = "all";

/** Owner night check: pick a waiter, then see cash, receipts sent, café accounts, and what is left. */
export function WaiterReceiptsPanel() {
  const [waiters, setWaiters] = useState<Waiter[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [periods, setPeriods] = useState<Period[] | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch<{ data: Waiter[] }>("/receipt-checks/waiters")
      .then((r) => setWaiters(r.data ?? []))
      .catch((e) => {
        setWaiters([]);
        toast.error(friendlyError(e, "Couldn't load waiters."));
      });
  }, []);

  useEffect(() => {
    if (!picked) {
      setPeriods(null);
      return;
    }
    let live = true;
    setLoading(true);
    apiFetch<{ data: { periods: Period[] } }>(`/receipt-checks/waiters/${picked}`)
      .then((r) => live && setPeriods(r.data?.periods ?? []))
      .catch((e) => live && toast.error(friendlyError(e, "Couldn't load this waiter's totals.")))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [picked]);

  if (waiters === null) {
    return <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">Loading waiters…</p>;
  }
  if (waiters.length === 0) {
    return <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">No waiters yet.</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {waiters.map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => setPicked(w.id)}
            className={cn(
              "rounded-full px-4 py-2 text-sm font-semibold shadow-soft",
              picked === w.id ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-primary/5",
            )}>
            {w.name}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setPicked(ALL)}
          className={cn(
            "rounded-full px-4 py-2 text-sm font-semibold shadow-soft",
            picked === ALL ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-primary/5",
          )}>
          All waiters
        </button>
      </div>

      {!picked ? (
        <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">Choose a waiter.</p>
      ) : loading || !periods ? (
        <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">Loading totals…</p>
      ) : (
        <div className="space-y-5">
          {periods.map((p) => (
            <section key={p.key} className="space-y-3">
              <h2 className="text-base font-semibold">
                {p.label}
                {p.date ? <span className="ml-2 text-sm font-normal text-muted-foreground">· {p.date}</span> : null}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <StoreStat label="Money to get" value={formatETB(p.cash)} icon={BanknoteIcon} tone={tones.mint} />
                <StoreStat label="Verified sent" value={formatETB(p.sent)} icon={SendIcon} tone={tones.sea} />
                <StoreStat label="Left to send" value={formatETB(p.left)} icon={WalletIcon} tone={tones.sun} />
              </div>
              {p.accounts.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {p.accounts.map((a) => (
                    <StoreStat
                      key={`${p.key}:${a.method}:${a.account || a.label}`}
                      label={a.label}
                      value={formatETB(a.amount)}
                      icon={WalletIcon}
                      tone={tones.sea}
                    />
                  ))}
                </div>
              ) : null}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
