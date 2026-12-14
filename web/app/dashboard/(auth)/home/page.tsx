"use client";

import { useMemo } from "react";
import Link from "next/link";

import { Skeleton } from "@/components/ui/skeleton";
import { getUser } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { t, tr } from "@/lib/i18n";
import { useIsClient } from "@/hooks/use-is-client";
import { visibleNav, type NavArea } from "@/components/layout/sidebar/nav-data";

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

      <nav aria-label="Places" className="grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-3">
        {areas === null
          ? [...Array(6)].map((_, i) => <Skeleton key={i} className="aspect-[4/3] rounded-card" />)
          : areas.map((a) => <AreaCard key={a.title} area={a} />)}
      </nav>
    </div>
  );
}
