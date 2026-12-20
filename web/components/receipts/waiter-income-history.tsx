"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { BanknoteIcon, SendIcon, WalletIcon } from "@/components/icons";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/segmented";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { apiFetch } from "@/lib/api";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Waiter = { id: string; name: string };
type AccountTotal = { method: string; account: string; name: string; label: string; amount: number };
type DayMoney = {
  key: string;
  label: string;
  date: string | null;
  cash: number;
  sent: number;
  left: number;
  accounts: AccountTotal[];
};
type History = {
  waiter: { id: string; name: string };
  days: DayMoney[];
  total: { cash: number; sent: number; left: number; accounts: AccountTotal[] };
};

type Filter = "all" | "today" | "yesterday" | "day" | "range";

const ALL = "all";

const isoDay = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const niceDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Each calendar day stays on its own row. All time lists every day that has money. */
export function WaiterIncomeHistory() {
  const [waiters, setWaiters] = useState<Waiter[] | null>(null);
  const [picked, setPicked] = useState(ALL);
  const [filter, setFilter] = useState<Filter>("all");
  const today = useMemo(() => isoDay(new Date()), []);
  const yesterday = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return isoDay(d);
  }, []);
  const [oneDay, setOneDay] = useState(today);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [history, setHistory] = useState<History | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch<{ data: Waiter[] }>("/receipt-checks/waiters")
      .then((r) => setWaiters(r.data ?? []))
      .catch((e) => {
        setWaiters([]);
        toast.error(friendlyError(e, "Couldn't load waiters."));
      });
  }, []);

  const query = useMemo(() => {
    if (filter === "all") return "all=1";
    if (filter === "today") return `from=${today}&to=${today}`;
    if (filter === "yesterday") return `from=${yesterday}&to=${yesterday}`;
    if (filter === "day") return `from=${oneDay}&to=${oneDay}`;
    const start = from <= to ? from : to;
    const end = from <= to ? to : from;
    return `from=${start}&to=${end}`;
  }, [filter, today, yesterday, oneDay, from, to]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    apiFetch<{ data: History }>(`/receipt-checks/waiters/${picked}/history?${query}`)
      .then((r) => live && setHistory(r.data ?? null))
      .catch((e) => {
        if (!live) return;
        setHistory(null);
        toast.error(friendlyError(e, "Couldn't load income history."));
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [picked, query]);

  if (waiters === null) {
    return <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">Loading waiters…</p>;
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

      <div className="space-y-3">
        <Segmented<Filter>
          aria-label="Income period"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All time" },
            { value: "today", label: "Today" },
            { value: "yesterday", label: "Yesterday" },
            { value: "day", label: "One day" },
            { value: "range", label: "Date range" },
          ]}
        />
        {filter === "day" ? (
          <Input type="date" aria-label="Day" max={today} value={oneDay} onChange={(e) => setOneDay(e.target.value)} className="max-w-[12rem]" />
        ) : null}
        {filter === "range" ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" aria-label="From" max={today} value={from} onChange={(e) => setFrom(e.target.value)} className="max-w-[12rem]" />
            <span className="text-sm text-muted-foreground">to</span>
            <Input type="date" aria-label="To" max={today} value={to} onChange={(e) => setTo(e.target.value)} className="max-w-[12rem]" />
          </div>
        ) : null}
      </div>

      {loading || !history ? (
        <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">Loading history…</p>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-base font-semibold">
              {history.waiter.name}
              <span className="ml-2 text-sm font-normal text-muted-foreground">· {filter === "all" ? "All time" : "Total"}</span>
            </h2>
            <MoneyCards cash={history.total.cash} sent={history.total.sent} left={history.total.left} />
            <AccountCards accounts={history.total.accounts} />
          </section>

          {history.days.length === 0 ? (
            <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">No waiter money in this period.</p>
          ) : (
            <div className="space-y-3">
              <h2 className="text-base font-semibold">Each day</h2>
              {history.days.map((day) => (
                <section key={day.key} className="space-y-3 rounded-card bg-card p-4 shadow-soft sm:p-5">
                  <h3 className="font-semibold">{day.date ? niceDay(day.date) : day.label}</h3>
                  <MoneyCards cash={day.cash} sent={day.sent} left={day.left} />
                  <AccountCards accounts={day.accounts} />
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function MoneyCards({ cash, sent, left }: { cash: number; sent: number; left: number }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <StoreStat label="Money to get" value={formatETB(cash)} icon={BanknoteIcon} tone={tones.mint} />
      <StoreStat label="Verified sent" value={formatETB(sent)} icon={SendIcon} tone={tones.sea} />
      <StoreStat label="Left to send" value={formatETB(left)} icon={WalletIcon} tone={tones.sun} />
    </div>
  );
}

function AccountCards({ accounts }: { accounts: AccountTotal[] }) {
  if (!accounts.length) return null;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {accounts.map((a) => (
        <StoreStat key={`${a.method}:${a.account || a.label}`} label={a.label} value={formatETB(a.amount)} icon={WalletIcon} tone={tones.sea} />
      ))}
    </div>
  );
}
