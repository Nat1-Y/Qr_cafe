"use client";

import { useEffect, useState } from "react";

import { BanknoteIcon, ReceiptTextIcon } from "@/components/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { SectionCard } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { Orders, Payments } from "@/lib/resources";
import { can } from "@/lib/permissions";
import { formatETB } from "@/lib/format";
import {
  DateFilterBar,
  periodQuery,
  type DateFilterPreset,
  type DateRange,
} from "@/components/date-filter-bar";
import { useIsClient } from "@/hooks/use-is-client";

type Period = { preset: DateFilterPreset; range: DateRange; label: string };

// Daily work: the date pills and two big cards. The cards show numbers for the
// chosen days, and open their page with the same days chosen.
export default function DailyWorkPage() {
  const isClient = useIsClient();
  const [period, setPeriod] = useState<Period | null>(null);
  const [orders, setOrders] = useState<number | null>(null);
  const [money, setMoney] = useState<number | null>(null);

  const from = period?.range.from;
  const to = period?.range.to;

  useEffect(() => {
    if (!from || !to) return;
    let live = true;
    const when = { page: 1, limit: 1, date_from: from, date_to: to };
    if (can("orders", "read"))
      Orders.page({ ...when, exclude_delivery: "1", exclude_organization: "1" })
        .then((r) => live && setOrders(Number(r.stats?.total_orders ?? 0)))
        .catch(() => live && setOrders(0));
    if (can("payments", "read"))
      Payments.page({ ...when, channel: "staff" })
        .then((r) => live && setMoney(Number(r.stats?.collected ?? 0)))
        .catch(() => live && setMoney(0));
    // A newer choice wins over an answer that comes back late.
    return () => {
      live = false;
    };
  }, [from, to]);

  const query = period ? `?${periodQuery(period.preset, period.range)}` : "";
  const label = period?.label ?? "Today";

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <PageHeader title="Daily work" />

      <DateFilterBar
        inline
        onChange={(range, meta) => {
          // Show "…" until the new numbers come back.
          if (range.from !== from || range.to !== to) {
            setOrders(null);
            setMoney(null);
          }
          setPeriod({ preset: meta.preset, range, label: meta.label });
        }}
      />

      <nav aria-label="Daily work" className="grid gap-5 sm:grid-cols-2">
        {!isClient ? (
          [...Array(2)].map((_, i) => <Skeleton key={i} className="min-h-48 rounded-card" />)
        ) : (
          <>
            {can("orders", "read") && (
              <SectionCard
                link={{
                  key: "orders",
                  title: "Orders",
                  href: `/dashboard/orders${query}`,
                  icon: ReceiptTextIcon,
                  tone: tones.sky,
                }}
                value={orders == null ? "…" : orders}
                detail={label}
              />
            )}
            {can("payments", "read") && (
              <SectionCard
                link={{
                  key: "money",
                  title: "Money in",
                  href: `/dashboard/payments${query}`,
                  icon: BanknoteIcon,
                  tone: tones.mint,
                }}
                value={money == null ? "…" : formatETB(money)}
                detail={label}
              />
            )}
          </>
        )}
      </nav>
    </div>
  );
}
