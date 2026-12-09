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
import { todayIso } from "@/components/date-filter-bar";
import { useIsClient } from "@/hooks/use-is-client";

const ordersCard = {
  key: "orders",
  title: "Orders",
  href: "/dashboard/orders",
  icon: ReceiptTextIcon,
  tone: tones.sky,
};

const moneyCard = {
  key: "money",
  title: "Money in",
  href: "/dashboard/payments",
  icon: BanknoteIcon,
  tone: tones.mint,
};

// Daily work: two big cards, nothing else. Each shows today's number.
export default function DailyWorkPage() {
  const isClient = useIsClient();
  const [orders, setOrders] = useState<number | null>(null);
  const [money, setMoney] = useState<number | null>(null);

  useEffect(() => {
    const day = todayIso();
    const today = { page: 1, limit: 1, date_from: day, date_to: day };
    if (can("orders", "read"))
      Orders.page({ ...today, exclude_delivery: "1", exclude_organization: "1" })
        .then((r) => setOrders(Number(r.stats?.total_orders ?? 0)))
        .catch(() => {});
    if (can("payments", "read"))
      Payments.page({ ...today, channel: "staff" })
        .then((r) => setMoney(Number(r.stats?.collected ?? 0)))
        .catch(() => {});
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-8 pt-2">
      <PageHeader title="Daily work" />

      <nav aria-label="Daily work" className="grid gap-5 sm:grid-cols-2">
        {!isClient ? (
          [...Array(2)].map((_, i) => <Skeleton key={i} className="min-h-56 rounded-card" />)
        ) : (
          <>
            {can("orders", "read") && (
              <SectionCard
                link={ordersCard}
                value={orders == null ? "…" : orders}
                detail="Orders today"
              />
            )}
            {can("payments", "read") && (
              <SectionCard
                link={moneyCard}
                value={money == null ? "…" : formatETB(money)}
                detail="Money in today"
              />
            )}
          </>
        )}
      </nav>
    </div>
  );
}
