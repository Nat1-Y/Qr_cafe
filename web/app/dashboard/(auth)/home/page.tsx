"use client";

import { useMemo } from "react";
import Link from "next/link";

import { Skeleton } from "@/components/ui/skeleton";
import { getUser } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { t, tr } from "@/lib/i18n";
import { useIsClient } from "@/hooks/use-is-client";
import { visibleNav, type NavArea, type NavLink } from "@/components/layout/sidebar/nav-data";
import { ChevronRightIcon } from "@/components/icons";

function greeting(hour: number) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

// One card per area of the side menu. A tap opens the area's first page.
function AreaCard({ area }: { area: NavArea }) {
  return (
    <Link
      href={area.home ?? area.items[0].href}
      className={cn(
        "group flex aspect-[4/3] flex-col justify-between rounded-card p-6 outline-none",
        "text-white shadow-soft transition-[transform,box-shadow,filter] duration-300 ease-out",
        "hover:brightness-110 motion-safe:hover:-translate-y-0.5",
        "focus-visible:ring-4 focus-visible:ring-ring",
        area.tone.bold,
      )}>
      <span className="grid size-12 place-items-center rounded-2xl bg-white/20">
        <area.icon className="size-6" />
      </span>
      <span className="text-lg leading-tight font-semibold">{area.title}</span>
    </Link>
  );
}

// Daily work pages open inside the Daily work page (?open=…), not on their own.
const dailyOpen: Record<string, string> = {
  "/dashboard/payments/mine": "mine",
  "/dashboard/orders": "orders",
  "/dashboard/payments": "money",
  "/dashboard/payments/customer": "customer",
  "/dashboard/payments/items": "items",
  "/dashboard/reports/waiters": "waiters",
  "/dashboard/tables": "tables",
};

function linkHref(area: NavArea, item: NavLink) {
  if (area.home === "/dashboard/daily" && dailyOpen[item.href]) return `/dashboard/daily?open=${dailyOpen[item.href]}`;
  if (area.homeOnly && area.items.length === 1 && area.home) return area.home;
  return item.href;
}

// Phone: no side menu to open. Each area is a coloured card with all its
// pages listed right beside it, so everything is one tap away.
function AreaRow({ area }: { area: NavArea }) {
  const single = area.items.length === 1;
  return (
    <div className="flex gap-3">
      <Link
        href={area.home ?? area.items[0].href}
        className={cn(
          "flex w-[7.5rem] shrink-0 flex-col justify-between gap-3 rounded-card p-3.5 text-white shadow-soft outline-none",
          "focus-visible:ring-4 focus-visible:ring-ring active:brightness-110",
          area.tone.bold,
        )}>
        <span className="grid size-10 place-items-center rounded-2xl bg-white/20">
          <area.icon className="size-5" />
        </span>
        <span className="text-[15px] leading-tight font-semibold">{area.title}</span>
      </Link>
      <ul className="flex min-w-0 flex-1 flex-col justify-center divide-y divide-border/60 rounded-card bg-card px-1 shadow-soft">
        {area.items.map((item) => {
          const Icon = item.icon ?? area.icon;
          return (
            <li key={item.href}>
              <Link
                href={linkHref(area, item)}
                className="flex min-h-12 items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-muted">
                <Icon className={cn("size-[18px] shrink-0", area.tone.ink)} />
                <span className="min-w-0 flex-1 truncate">{single ? area.blurb : item.title}</span>
                <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function HomePage() {
  // Name and areas come from the sign-in cookie, so read them after the first paint.
  const isClient = useIsClient();
  const { hello, areas } = useMemo(() => {
    if (!isClient) return { hello: "Welcome", areas: null as NavArea[] | null };
    const u = getUser();
    const name = (u?.full_name || u?.username || "").trim().split(/\s+/)[0];
    const nav = visibleNav();
    return {
      hello: name ? t("{hi}, {name}", { hi: tr(greeting(new Date().getHours())), name }) : greeting(new Date().getHours()),
      areas: nav.kind === "business" ? nav.areas : [],
    };
  }, [isClient]);

  return (
    <div className="mx-auto max-w-4xl space-y-8 pt-2">
      <h1 className="text-[26px] leading-tight font-medium tracking-[-0.025em] text-foreground sm:text-title">
        {hello}
      </h1>

      {/* Phone: cards with their pages listed beside them. */}
      <nav aria-label="Places" className="space-y-3 md:hidden">
        {areas === null
          ? [...Array(5)].map((_, i) => <Skeleton key={i} className="h-28 rounded-card" />)
          : areas.map((a) => <AreaRow key={a.title} area={a} />)}
      </nav>

      <nav aria-label="Places" className="hidden grid-cols-2 gap-4 sm:gap-5 md:grid lg:grid-cols-3">
        {areas === null
          ? [...Array(6)].map((_, i) => <Skeleton key={i} className="aspect-[4/3] rounded-card" />)
          : areas.map((a) => <AreaCard key={a.title} area={a} />)}
      </nav>
    </div>
  );
}
