"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { ArrowRightIcon, CheckCircle2Icon } from "@/components/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { Inventory, StockLocations } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { countLowOverall, placeStats, type StockItem } from "@/lib/inventory/stock";
import { useStoreLinks } from "@/components/store/store-shell";
import { PlaceCard, SectionCard, type PlaceWithNote } from "@/components/store/store-cards";
import {
  inventorySection,
  locationsSection,
  manageSection,
  placeTones,
  qtyText,
  statusTone,
  stockStatus,
  toneFor,
} from "@/components/store/store-theme";

const totalQty = (item: StockItem) =>
  (item.stock_by_location ?? []).reduce((s, x) => s + Number(x.quantity || 0), 0);

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

function SectionHead({ title, href, linkText }: { title: string; href?: string; linkText?: string }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      {href && (
        <Link href={href} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
          {linkText}
          <ArrowRightIcon className="size-4" />
        </Link>
      )}
    </div>
  );
}

export default function StoreOverviewPage() {
  const links = useStoreLinks();
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [places, setPlaces] = useState<PlaceWithNote[] | null>(null);
  const [waiting, setWaiting] = useState<number | null>(null);

  useEffect(() => {
    // Only ask for what this person may see.
    const jobs: Promise<unknown>[] = [];
    if (can("inventory", "read")) jobs.push(Inventory.list().then(setItems));
    if (can("stock_locations", "read") || can("inventory", "read")) jobs.push(StockLocations.list().then(setPlaces));
    if (can("transfers", "read"))
      jobs.push(
        Inventory.transfers({ page: 1, limit: 1 }).then((r) =>
          setWaiting(Number((r.stats as Record<string, number>)?.sent ?? 0)),
        ),
      );
    Promise.all(jobs).catch((e) => toast.error(friendlyError(e)));
  }, []);

  const low = useMemo(
    () =>
      (items ?? [])
        .filter((i) => stockStatus(totalQty(i), i.min_quantity) !== "ok")
        // Items with a warning level first, then the emptiest.
        .sort(
          (a, b) =>
            Number(!(Number(a.min_quantity) > 0)) - Number(!(Number(b.min_quantity) > 0)) ||
            totalQty(a) - totalQty(b),
        ),
    [items],
  );
  const lowCount = useMemo(() => (items ? countLowOverall(items) : 0), [items]);
  const stats = useMemo(() => (items && places ? placeStats(places, items) : null), [items, places]);
  const tones = useMemo(() => placeTones(places ?? []), [places]);

  const show = (key: string) => links?.sections.some((s) => s.key === key);

  const cardFor = (key: string) => {
    if (key === inventorySection.key)
      return (
        <SectionCard
          key={key}
          link={inventorySection}
          value={items ? plural(items.length, "item") : "…"}
          detail={items ? (lowCount > 0 ? `${lowCount} running low` : "Every item has enough") : undefined}
        />
      );
    if (key === locationsSection.key)
      return (
        <SectionCard
          key={key}
          link={locationsSection}
          value={places ? plural(places.length, "place") : "…"}
          detail={places?.find((p) => p.is_default)?.name ? `Main: ${places.find((p) => p.is_default)!.name}` : undefined}
        />
      );
    return (
      <SectionCard
        key={key}
        link={manageSection}
        value={waiting != null ? plural(waiting, "move") : undefined}
        detail={waiting != null ? "not received yet" : undefined}
      />
    );
  };

  return (
    <div className="space-y-8">
      <PageHeader title="Store" description="Everything you keep: your items, your stock places, and moving stock." />

      <nav aria-label="Store sections" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {links === null
          ? [...Array(3)].map((_, i) => <Skeleton key={i} className="min-h-48 rounded-card" />)
          : links.sections.map((s) => cardFor(s.key))}
      </nav>

      {show("inventory") && (
        <section className="space-y-3">
          <SectionHead title="Needs your eye" href={inventorySection.href} linkText="All items" />
          {items === null ? (
            <Skeleton className="h-24 rounded-card" />
          ) : low.length === 0 ? (
            <div className="flex items-center gap-3 rounded-card bg-[#e1f6ee] p-5 text-[#17855c]">
              <CheckCircle2Icon className="size-6 shrink-0" />
              <p className="font-medium">Every item has enough stock. Nothing to buy right now.</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {low.slice(0, 8).map((item) => {
                const qty = totalQty(item);
                const s = statusTone[stockStatus(qty, item.min_quantity)];
                const tone = toneFor(item.id);
                return (
                  <Link
                    key={item.id}
                    href={inventorySection.href}
                    className="flex items-center gap-3 rounded-card bg-card p-4 shadow-soft outline-none transition-transform focus-visible:ring-4 focus-visible:ring-ring motion-safe:hover:-translate-y-0.5">
                    <span
                      className={cn(
                        "grid size-10 shrink-0 place-items-center rounded-2xl font-semibold text-white uppercase",
                        tone.bold,
                      )}>
                      {item.name.trim().charAt(0) || "?"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-foreground">{item.name}</p>
                      <p className="text-sm text-muted-foreground tabular-nums">
                        {qtyText(qty)} {item.base_unit}
                        {Number(item.min_quantity) > 0 && ` · warn below ${qtyText(Number(item.min_quantity))}`}
                      </p>
                    </div>
                    <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", s.pill)}>{s.label}</span>
                  </Link>
                );
              })}
            </div>
          )}
          {low.length > 8 && <p className="text-sm text-muted-foreground">And {low.length - 8} more in Inventory.</p>}
        </section>
      )}

      {show("locations") && (
        <section className="space-y-3">
          <SectionHead title="Your stock places" href={locationsSection.href} linkText="Store locations" />
          {places === null ? (
            <Skeleton className="h-48 rounded-card" />
          ) : places.length === 0 ? (
            <div className="rounded-card bg-card p-6 text-center text-sm text-muted-foreground shadow-soft">
              No stock places yet.{" "}
              <Link href={locationsSection.href} className="font-semibold text-primary hover:underline">
                Add one
              </Link>{" "}
              to start counting stock.
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {places.map((p) => (
                <PlaceCard
                  key={p.id}
                  place={p}
                  tone={tones[p.id]}
                  stats={stats?.[p.id]}
                  href={items ? `${inventorySection.href}?place=${p.id}` : undefined}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
