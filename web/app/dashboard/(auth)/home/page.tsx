"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

import { Skeleton } from "@/components/ui/skeleton";
import { getUser } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { t, tr } from "@/lib/i18n";
import { useIsClient } from "@/hooks/use-is-client";
import { visibleNav, type NavArea } from "@/components/layout/sidebar/nav-data";
import { ChevronRightIcon } from "@/components/icons";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

function greeting(hour: number) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

// Areas with several pages and no page of their own open a small list from
// the bottom, so the owner never needs the side menu (on a phone it is hidden).
const opensList = (area: NavArea) => !area.home && area.items.length > 1;

const cardClass = (area: NavArea) =>
  cn(
    "relative flex aspect-[4/3] w-full flex-col justify-between overflow-hidden rounded-card p-5 text-left text-white outline-none sm:p-6",
    "shadow-soft transition-[transform,filter] duration-300 ease-out hover:brightness-110 active:scale-[0.98] motion-safe:hover:-translate-y-0.5",
    "focus-visible:ring-4 focus-visible:ring-ring",
    area.tone.bold,
  );

function CardFace({ area }: { area: NavArea }) {
  return (
    <>
      <span aria-hidden className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-white/10" />
      <span className="grid size-12 place-items-center rounded-2xl bg-white/20">
        <area.icon className="size-6" />
      </span>
      <span className="text-lg leading-tight font-semibold">{area.title}</span>
    </>
  );
}

function AreaCard({ area, onOpen }: { area: NavArea; onOpen: (a: NavArea) => void }) {
  if (opensList(area))
    return (
      <button type="button" onClick={() => onOpen(area)} className={cardClass(area)}>
        <CardFace area={area} />
      </button>
    );
  return (
    <Link href={area.home ?? area.items[0].href} className={cardClass(area)}>
      <CardFace area={area} />
    </Link>
  );
}

export default function HomePage() {
  // Name and areas come from the sign-in cookie, so read them after the first paint.
  const isClient = useIsClient();
  const [open, setOpen] = useState<NavArea | null>(null);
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
          : areas.map((a) => <AreaCard key={a.title} area={a} onOpen={setOpen} />)}
      </nav>

      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <SheetContent side="bottom" className="rounded-t-[28px] px-5 pt-6 pb-8">
          {open && (
            <>
              <SheetHeader className="flex-row items-center gap-3 p-0">
                <span className={cn("grid size-10 place-items-center rounded-2xl text-white", open.tone.bold)}>
                  <open.icon className="size-5" />
                </span>
                <SheetTitle className="text-lg">{open.title}</SheetTitle>
              </SheetHeader>
              <ul className="grid gap-1">
                {open.items.map((item) => {
                  const Icon = item.icon ?? open.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setOpen(null)}
                        className="flex items-center gap-3 rounded-2xl px-3 py-3 text-[15px] text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring active:bg-muted">
                        <span className={cn("grid size-9 place-items-center rounded-xl", open.tone.tile, open.tone.ink)}>
                          <Icon className="size-[18px]" />
                        </span>
                        <span className="flex-1">{item.title}</span>
                        <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
