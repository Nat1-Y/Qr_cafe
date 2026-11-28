"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

import { PageHeader } from "@/components/page-header";
import { DateFilterBar } from "@/components/date-filter-bar";
import { Orders, Payments } from "@/lib/resources";
import { formatETB, shortDate, humanize } from "@/lib/format";
import { salesSplit, monthRange, rangeBounds } from "@/lib/profit";

import { StatCards } from "@/components/stat-cards";
import { TopItems } from "@/components/top-items";
import { StatusBadge } from "@/components/status-badge";
import { formatOrderNumber, cn } from "@/lib/utils";
import { friendlyError } from "@/lib/errors";
import { getUser } from "@/lib/auth";
import { useIsClient } from "@/hooks/use-is-client";
import { ArrowRightIcon } from "@/components/icons";
import { visibleNav, type NavArea } from "@/components/layout/sidebar/nav-data";

const withinRange = (value: any, fromDt: Date | null, toDt: Date | null) => {
  if (!fromDt && !toDt) return true;
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return false;
  if (fromDt && dt < fromDt) return false;
  if (toDt && dt > toDt) return false;
  return true;
};

function greeting(hour: number) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

// One soft tile per area of the side menu. A tap opens the area's first page.
function AreaTile({ area }: { area: NavArea }) {
  const first = area.items[0];
  return (
    <Link
      href={first.href}
      className={cn(
        "group relative flex min-h-36 flex-col justify-between overflow-hidden rounded-card p-5 outline-none",
        "transition-[transform,box-shadow] duration-300 ease-out hover:shadow-soft motion-safe:hover:-translate-y-1",
        "focus-visible:ring-4 focus-visible:ring-ring",
        area.tone.tile,
      )}>
      {/* A soft round of light in the corner, like sun on paper. */}
      <span
        aria-hidden
        className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-white/60 blur-xl"
      />
      <span
        className={cn(
          "relative grid size-12 place-items-center rounded-2xl bg-white/85 shadow-[0_6px_16px_-10px_rgb(20_90_170/35%)]",
          area.tone.ink,
        )}>
        <area.icon className="size-6" />
      </span>
      <span className="relative mt-5 flex items-end justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-lg leading-tight font-medium text-foreground">{area.title}</span>
          <span className="mt-1 line-clamp-2 text-meta text-muted-foreground">{area.blurb}</span>
        </span>
        <ArrowRightIcon
          className={cn(
            "size-4 shrink-0 opacity-0 transition-all duration-300 group-hover:translate-x-0.5 group-hover:opacity-100 group-focus-visible:opacity-100",
            area.tone.ink,
          )}
        />
      </span>
    </Link>
  );
}

export default function HomePage() {
  const [orders, setOrders] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState(() => monthRange().from);
  const [dateTo, setDateTo] = useState(() => monthRange().to);

  // Name and areas come from the sign-in cookie, so read them after the first paint.
  const isClient = useIsClient();
  const { hello, areas } = useMemo(() => {
    if (!isClient) return { hello: "Welcome back", areas: null as NavArea[] | null };
    const u = getUser();
    const name = (u?.full_name || u?.username || "").trim().split(/\s+/)[0];
    const nav = visibleNav();
    return {
      hello: `${greeting(new Date().getHours())}${name ? `, ${name}` : ""}`,
      areas: nav.kind === "business" ? nav.areas : [],
    };
  }, [isClient]);

  useEffect(() => {
    Promise.all([
      // Organization orders settle on their own credit ledger, not as cash
      // sales — never count them toward the dashboard's totals/recent list.
      Orders.list({ exclude_organization: "1" }).catch(() => []),
      Payments.history().catch(() => []),
    ])
      .then(([ords, pays]) => {
        // Money a customer paid by phone shows only on Customer payments:
        // leave those payments and their orders out of this page.
        const allPays: any[] = Array.isArray(pays) ? pays : [];
        const guestOrderIds = new Set(
          allPays.filter((p) => p?.channel === "guest").map((p) => String(p?.order_id)),
        );
        setOrders(
          (Array.isArray(ords) ? ords : []).filter((o: any) => !guestOrderIds.has(String(o?.id))),
        );
        setPayments(allPays.filter((p) => p?.channel !== "guest"));
      })
      .catch((e) => toast.error(friendlyError(e)))
      .finally(() => setLoading(false));
  }, []);

  const { sales, inRange } = useMemo(() => {
    const { fromDt, toDt } = rangeBounds(dateFrom, dateTo);
    return {
      sales: salesSplit(orders, payments, fromDt, toDt),
      inRange: orders.filter((o) => withinRange(o?.created_at, fromDt, toDt)),
    };
  }, [orders, payments, dateFrom, dateTo]);

  const recent = inRange.slice(0, 6);
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="space-y-10">
      <PageHeader title={hello} description={`${today} · Where would you like to go?`} />

      <section aria-label="Places" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {areas === null
          ? [...Array(6)].map((_, i) => <Skeleton key={i} className="h-36 rounded-card" />)
          : areas.map((a) => <AreaTile key={a.title} area={a} />)}
      </section>

      <section className="space-y-5">
        <div>
          <h2 className="text-section text-foreground">Money</h2>
          <p className="text-meta text-muted-foreground">How sales are going.</p>
        </div>

        <DateFilterBar
          viewingPrefix="Showing"
          onChange={(range) => {
            setDateFrom(range.from ?? "");
            setDateTo(range.to ?? "");
          }}
        />

        <StatCards
          loading={loading}
          className="grid gap-3 sm:grid-cols-3"
          cards={[
            { label: "Money in", value: formatETB(sales.paid), hint: "Paid", valueClass: "text-success" },
            { label: "Not paid yet", value: formatETB(sales.unpaid), hint: "Still owed", valueClass: "text-destructive" },
            { label: "Orders", value: inRange.length, hint: "In these dates" },
          ]}
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="gap-0 overflow-hidden py-0 lg:col-span-2">
            <div className="px-5 py-4">
              <h2 className="text-section text-foreground">Recent orders</h2>
              <p className="text-meta text-muted-foreground">Newest first.</p>
            </div>
            {loading ? (
              <div className="space-y-3 px-5 pb-5">
                {[...Array(4)].map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : recent.length === 0 ? (
              <p className="px-5 py-12 text-center text-sm text-muted-foreground">No orders in these dates.</p>
            ) : (
              <ul className="divide-y divide-border">
                {recent.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-row-hover">
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground">
                        {formatOrderNumber(o)}
                        {o.table_number ? ` · Table ${o.table_number}` : o.type ? ` · ${humanize(o.type)}` : ""}
                      </p>
                      <p className="text-meta text-muted-foreground">{shortDate(o.created_at)}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="font-semibold text-foreground">{formatETB(o.total_amount)}</span>
                      <StatusBadge kind="order" status={String(o?.payment_status).toLowerCase() === "paid" ? "paid" : o.status} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <TopItems orders={inRange} limit={5} />
        </div>
      </section>
    </div>
  );
}
