"use client";

import { tn } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import { ArrowRightIcon, BookOpenIcon, ClipboardListIcon } from "@/components/icons";
import { tones as navTones } from "@/components/layout/sidebar/nav-data";
import { PageHeader } from "@/components/page-header";
import { Inventory, StockLocations, StoreRequests } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { roleMayOpen } from "@/lib/role-pages";
import { useIsClient } from "@/hooks/use-is-client";
import { cn } from "@/lib/utils";
import { placeStats, type StockItem, type StockPlace } from "@/lib/inventory/stock";
import { useIsStorekeeper } from "@/components/store/store-shell";
import { locationsSection, placeTones } from "@/components/store/store-theme";

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

// The Store: one card, "Store locations". Everything else lives inside each store.
export default function StorePage() {
  const router = useRouter();
  const storekeeper = useIsStorekeeper();
  const isClient = useIsClient();
  const owner = isClient && roleMayOpen(getUser()?.role, "/dashboard/store/day-book");
  const [places, setPlaces] = useState<StockPlace[] | null>(null);
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [waiting, setWaiting] = useState<number | null>(null);

  // Storekeepers go straight to their own stores.
  useEffect(() => {
    if (storekeeper) router.replace(locationsSection.href);
  }, [storekeeper, router]);

  useEffect(() => {
    StockLocations.list()
      .then(setPlaces)
      .catch((e) => toast.error(friendlyError(e)));
    if (can("inventory", "read")) Inventory.list().then(setItems).catch(() => setItems(null));
    StoreRequests.summary()
      .then((s) => setWaiting(s.to_approve))
      .catch(() => setWaiting(0));
  }, []);

  const tones = useMemo(() => placeTones(places ?? []), [places]);
  const low = useMemo(() => {
    if (!places || !items) return 0;
    return Object.values(placeStats(places, items)).reduce((s, x) => s + x.lowStock, 0);
  }, [places, items]);

  const Icon = locationsSection.icon;

  return (
    <div className="space-y-8">
      <PageHeader title="Store" />

      <div className="grid max-w-5xl gap-5 md:grid-cols-2">
      <Link
        href={locationsSection.href}
        className={cn(
          "group relative flex min-h-64 flex-col justify-between gap-8 overflow-hidden rounded-card p-7 text-white outline-none",
          "shadow-soft transition-[transform,filter] duration-300 ease-out hover:brightness-110 motion-safe:hover:-translate-y-0.5",
          "focus-visible:ring-4 focus-visible:ring-ring",
          locationsSection.tone.bold,
        )}>
        {/* soft light circles */}
        <span aria-hidden className="pointer-events-none absolute -top-14 -right-14 size-52 rounded-full bg-white/10" />
        <span aria-hidden className="pointer-events-none absolute -bottom-20 left-1/3 size-44 rounded-full bg-white/5" />

        <div className="flex items-start justify-between gap-3">
          <span className="grid size-14 place-items-center rounded-2xl bg-white/20">
            <Icon className="size-7" />
          </span>
          <ArrowRightIcon className="size-6 opacity-70 transition-transform group-hover:translate-x-1" />
        </div>

        <div className="space-y-3">
          <p className="text-2xl leading-tight font-semibold">{locationsSection.title}</p>
          <p className="text-4xl leading-none font-semibold tabular-nums">
            {places ? plural(places.length, "store") : "…"}
          </p>
          {low > 0 && <p className="text-sm text-white/90">{tn(low, "{n} item running low", "{n} items running low")}</p>}

          {places && places.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {places.slice(0, 8).map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-1 text-xs font-semibold">
                  <span className={cn("size-2 rounded-full ring-2 ring-white/70", tones[p.id]?.dot)} />
                  {p.name}
                </span>
              ))}
              {places.length > 8 && (
                <span className="rounded-full bg-white/20 px-2.5 py-1 text-xs font-semibold">+{places.length - 8}</span>
              )}
            </div>
          )}
        </div>
      </Link>

      {/* What the storekeepers ask for */}
      <Link
        href="/dashboard/store/requests"
        className={cn(
          "group relative flex min-h-64 flex-col justify-between gap-8 overflow-hidden rounded-card p-7 text-white outline-none",
          "shadow-soft transition-[transform,filter] duration-300 ease-out hover:brightness-110 motion-safe:hover:-translate-y-0.5",
          "focus-visible:ring-4 focus-visible:ring-ring",
          navTones.lilac.bold,
        )}>
        <span aria-hidden className="pointer-events-none absolute -top-14 -right-14 size-52 rounded-full bg-white/10" />
        <div className="flex items-start justify-between gap-3">
          <span className="grid size-14 place-items-center rounded-2xl bg-white/20">
            <ClipboardListIcon className="size-7" />
          </span>
          <ArrowRightIcon className="size-6 opacity-70 transition-transform group-hover:translate-x-1" />
        </div>
        <div className="space-y-3">
          <p className="text-2xl leading-tight font-semibold">Requests</p>
          <p className="text-4xl leading-none font-semibold tabular-nums">
            {waiting === null ? "…" : waiting === 0 ? "All done" : `${waiting} waiting`}
          </p>
          <p className="text-sm text-white/90">Item and purchase requests from storekeepers</p>
        </div>
      </Link>

      {/* How many there were on any day: owners only */}
      {owner && (
        <Link
          href="/dashboard/store/day-book"
          className={cn(
            "group relative flex min-h-64 flex-col justify-between gap-8 overflow-hidden rounded-card p-7 text-white outline-none",
            "shadow-soft transition-[transform,filter] duration-300 ease-out hover:brightness-110 motion-safe:hover:-translate-y-0.5",
            "focus-visible:ring-4 focus-visible:ring-ring",
            navTones.peach.bold,
          )}>
          <span aria-hidden className="pointer-events-none absolute -top-14 -right-14 size-52 rounded-full bg-white/10" />
          <div className="flex items-start justify-between gap-3">
            <span className="grid size-14 place-items-center rounded-2xl bg-white/20">
              <BookOpenIcon className="size-7" />
            </span>
            <ArrowRightIcon className="size-6 opacity-70 transition-transform group-hover:translate-x-1" />
          </div>
          <div className="space-y-3">
            <p className="text-2xl leading-tight font-semibold">Store day book</p>
            <p className="text-sm text-white/90">How many there were on any day</p>
          </div>
        </Link>
      )}
      </div>
    </div>
  );
}
