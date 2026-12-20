"use client";

import { useEffect, useState } from "react";

import { BanknoteIcon, UserIcon, type IconType } from "@/components/icons";
import { DateFilterBar, type DateRange } from "@/components/date-filter-bar";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { friendlyError } from "@/lib/errors";
import { formatETB } from "@/lib/format";
import { toast } from "@/lib/i18n/toast";
import { Orders } from "@/lib/resources";
import { cn } from "@/lib/utils";

type Money = { inHand: number; withWaiters: number };

/**
 * My money: only two amounts for the chosen days. Money that came in (paid
 * orders) and money still with waiters (orders not paid yet). No lists.
 * Guests pay before their own orders are sent, so an unpaid order is always
 * one a member of staff took.
 */
export default function MyMoneyPage() {
  const [range, setRange] = useState<DateRange | null>(null);
  const [money, setMoney] = useState<Money | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!range?.from || !range.to) return;
    let live = true;
    // Same rules as the Orders page, so both always show the same amounts.
    Orders.page({
      page: 1,
      limit: 1,
      date_from: range.from,
      date_to: range.to,
      exclude_delivery: "1",
      exclude_organization: "1",
    })
      .then((r) => {
        if (live)
          setMoney({ inHand: Number(r.stats?.collected ?? 0), withWaiters: Number(r.stats?.outstanding ?? 0) });
      })
      .catch((e) => {
        if (!live) return;
        setMoney(null);
        toast.error(friendlyError(e));
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [range]);

  return (
    <div className="space-y-6">
      <PageHeader title="My money" />

      <DateFilterBar
        inline
        allTime
        onChange={(r) => {
          setLoading(true);
          setRange(r);
        }}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <MoneyCard
          label="In my hand"
          hint="Orders already paid"
          icon={BanknoteIcon}
          tile="bg-success/10 text-success"
          ink="text-success"
          amount={money?.inHand}
          loading={loading}
        />
        <MoneyCard
          label="With waiters"
          hint="Orders not paid yet"
          icon={UserIcon}
          tile="bg-warning/10 text-warning"
          ink="text-warning"
          amount={money?.withWaiters}
          loading={loading}
        />
      </div>
    </div>
  );
}

function MoneyCard({
  label,
  hint,
  icon: Icon,
  tile,
  ink,
  amount,
  loading,
}: {
  label: string;
  hint: string;
  icon: IconType;
  tile: string;
  ink: string;
  amount?: number;
  loading: boolean;
}) {
  return (
    <div className="space-y-5 rounded-card bg-card p-6 shadow-soft sm:p-8">
      <div className="flex items-center gap-3">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl", tile)}>
          <Icon className="size-6" />
        </span>
        <div>
          <p className="text-lg leading-tight font-semibold text-foreground">{label}</p>
          <p className="text-sm text-muted-foreground">{hint}</p>
        </div>
      </div>
      {loading ? (
        <Skeleton className="h-10 w-44 rounded-full" />
      ) : (
        <p className={cn("text-3xl font-semibold break-words tabular-nums sm:text-4xl", ink)}>
          {amount == null ? "—" : formatETB(amount)}
        </p>
      )}
    </div>
  );
}
