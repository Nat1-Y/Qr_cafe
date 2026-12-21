"use client";

import { Fragment, Suspense, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import {
  ArmchairIcon,
  BanknoteIcon,
  ChevronDownIcon,
  CoffeeIcon,
  Coins as CoinsIcon,
  ReceiptTextIcon,
  SmartphoneIcon,
  WalletIcon,
  type IconType,
} from "@/components/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { EmbeddedPage, PageHeader } from "@/components/page-header";
import { tones, visibleNav, type Tone } from "@/components/layout/sidebar/nav-data";
import { todayIso } from "@/components/date-filter-bar";
import { Orders, Payments } from "@/lib/resources";
import { can } from "@/lib/permissions";
import { formatETB } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useIsClient } from "@/hooks/use-is-client";

const opening = () => <Skeleton className="h-96 rounded-card" />;

// Each Daily work page, loaded only when its card is opened.
type Section = {
  key: string;
  title: string;
  /** Small line under the title. */
  blurb: string;
  icon: IconType;
  tone: Tone;
  View: ComponentType;
  /** Takes the whole row. */
  wide?: boolean;
};

const sections: Record<string, Section> = {
  "/dashboard/payments/mine": {
    key: "mine",
    title: "My money",
    blurb: "In your hand and with waiters",
    icon: CoinsIcon,
    tone: tones.sea,
    View: dynamic(() => import("../payments/mine/page"), { loading: opening }),
    wide: true,
  },
  "/dashboard/orders": {
    key: "orders",
    title: "Orders",
    blurb: "Every order",
    icon: ReceiptTextIcon,
    tone: tones.sky,
    View: dynamic(() => import("../orders/page"), { loading: opening }),
  },
  "/dashboard/payments": {
    key: "money",
    title: "Money in",
    blurb: "Money your staff took",
    icon: BanknoteIcon,
    tone: tones.mint,
    View: dynamic(() => import("../payments/page"), { loading: opening }),
  },
  "/dashboard/payments/customer": {
    key: "customer",
    title: "Customer payments",
    blurb: "Paid by phone",
    icon: SmartphoneIcon,
    tone: tones.ocean,
    View: dynamic(() => import("../payments/customer/page"), { loading: opening }),
  },
  "/dashboard/payments/items": {
    key: "items",
    title: "Items sold",
    blurb: "What sold and how many",
    icon: CoffeeIcon,
    tone: tones.peach,
    View: dynamic(() => import("../payments/items/page"), { loading: opening }),
  },
  "/dashboard/reports/waiters": {
    key: "waiters",
    title: "Waiter earnings",
    blurb: "What each waiter sold",
    icon: WalletIcon,
    tone: tones.lilac,
    View: dynamic(() => import("../reports/waiters/page"), { loading: opening }),
  },
  "/dashboard/tables": {
    key: "tables",
    title: "Tables",
    blurb: "Tables and their QR codes",
    icon: ArmchairIcon,
    tone: tones.berry,
    View: dynamic(() => import("../tables/page"), { loading: opening }),
  },
};

// The open card lives in the address (?open=orders), so Back and refresh keep it.
export default function DailyWorkPage() {
  return (
    <Suspense>
      <DailyWork />
    </Suspense>
  );
}

function DailyWork() {
  const isClient = useIsClient();
  const router = useRouter();
  const pathname = usePathname();
  const openKey = useSearchParams().get("open");
  const panel = useRef<HTMLElement>(null);
  const [orders, setOrders] = useState<number | null>(null);
  const [money, setMoney] = useState<number | null>(null);
  const [phoneMoney, setPhoneMoney] = useState<number | null>(null);

  // Only the pages this person may open (same list as the side menu).
  const cards = useMemo(() => {
    if (!isClient) return null;
    const nav = visibleNav();
    const area = nav.kind === "business" ? nav.areas.find((a) => a.home === "/dashboard/daily") : undefined;
    return (area?.items ?? []).map((l) => sections[l.href]).filter(Boolean);
  }, [isClient]);

  const open = cards?.find((c) => c.key === openKey) ?? null;

  // Today's numbers on the Orders and Money in cards.
  useEffect(() => {
    let live = true;
    const today = todayIso();
    const when = { page: 1, limit: 1, date_from: today, date_to: today };
    if (can("orders", "read"))
      Orders.page({ ...when, exclude_delivery: "1", exclude_organization: "1" })
        .then((r) => live && setOrders(Number(r.stats?.total_orders ?? 0)))
        .catch(() => live && setOrders(null));
    if (can("payments", "read"))
      Payments.page({ ...when, channel: "staff" })
        .then((r) => live && setMoney(Number(r.stats?.collected ?? 0)))
        .catch(() => live && setMoney(null));
    if (can("payments", "read"))
      Payments.customer({ page: 1, limit: 1, date_from: today, date_to: today })
        .then((r) => live && setPhoneMoney(Number(r?.total ?? 0)))
        .catch(() => live && setPhoneMoney(null));
    return () => {
      live = false;
    };
  }, []);

  const toggle = (key: string) => {
    const next = key === openKey ? pathname : `${pathname}?open=${key}`;
    router.replace(next, { scroll: false });
    // On a phone the opened part is below all the cards: bring it into view.
    if (key !== openKey)
      setTimeout(() => panel.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  const today = (key: string) => {
    if (key === "orders" && orders != null) return orders;
    if (key === "money" && money != null) return formatETB(money);
    return null;
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 pt-2">
      <PageHeader title="Daily work" description="Tap a card to open it here." />

      <nav aria-label="Daily work" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {cards === null
          ? [...Array(6)].map((_, i) => <Skeleton key={i} className="min-h-32 rounded-card sm:min-h-36" />)
          : cards.map((c) => {
              const isOpen = c.key === open?.key;
              const value = today(c.key);
              return (
                <Fragment key={c.key}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls="daily-open"
                  onClick={() => toggle(c.key)}
                  className={cn(
                    "group relative flex min-h-32 flex-col justify-between overflow-hidden rounded-card p-4 text-left text-white outline-none sm:min-h-36 sm:p-5",
                    "shadow-soft transition-[transform,filter,opacity] duration-300 ease-out hover:brightness-110 motion-safe:hover:-translate-y-0.5",
                    "focus-visible:ring-4 focus-visible:ring-ring",
                    c.tone.bold,
                    c.wide && "col-span-full",
                    open && !isOpen && "opacity-55 hover:opacity-90",
                  )}>
                  {/* soft light circle in the corner */}
                  <span aria-hidden className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-white/10" />
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid size-10 place-items-center rounded-2xl bg-white/20 sm:size-11">
                      <c.icon className="size-5 sm:size-6" />
                    </span>
                    <ChevronDownIcon
                      aria-hidden
                      className={cn("size-5 opacity-80 transition-transform duration-300", isOpen && "rotate-180")}
                    />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-base leading-tight font-semibold sm:text-lg">{c.title}</p>
                    {value != null ? (
                      <p className="text-sm text-white/90">
                        <span className="text-xl font-semibold tabular-nums sm:text-2xl">{value}</span>{" "}
                        <span className="text-white/85">Today</span>
                      </p>
                    ) : (
                      <p className="text-sm text-white/85">{c.blurb}</p>
                    )}
                  </div>
                </button>
                {/* All money that came in today, added together, right under Money in. */}
                {c.key === "money" && money != null && (
                  <div className="col-span-full flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-card bg-card px-5 py-4 shadow-soft">
                    <div>
                      <p className="text-sm text-muted-foreground">Total money in today</p>
                      <p className="text-3xl font-bold text-success tabular-nums sm:text-4xl">
                        {formatETB(money + (phoneMoney ?? 0))}
                      </p>
                    </div>
                    {phoneMoney != null && phoneMoney > 0 && (
                      <p className="text-sm text-muted-foreground tabular-nums">
                        <span>Staff</span> {formatETB(money)} + <span>Phone</span> {formatETB(phoneMoney)}
                      </p>
                    )}
                  </div>
                )}
                </Fragment>
              );
            })}
        {cards?.length === 0 && (
          <p className="col-span-full text-sm text-muted-foreground">Nothing here for you yet.</p>
        )}
      </nav>

      <section
        id="daily-open"
        ref={panel}
        aria-label={open?.title}
        className="scroll-mt-20">
        {open && (
          <div key={open.key} className="animate-in fade-in slide-in-from-top-2 space-y-4 duration-300">
            <div className="flex items-center gap-3">
              <span className={cn("grid size-9 place-items-center rounded-xl text-white", open.tone.bold)}>
                <open.icon className="size-5" />
              </span>
              <h2 className="text-xl font-semibold text-foreground">{open.title}</h2>
            </div>
            <EmbeddedPage.Provider value>
              <open.View />
            </EmbeddedPage.Provider>
          </div>
        )}
      </section>
    </div>
  );
}
