"use client";

import { tn } from "@/lib/i18n";
import { t } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";
import { CameraIcon, ExternalLinkIcon, SearchIcon, UtensilsCrossedIcon, XIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { GuestMenuItemCard } from "@/components/guest-page/GuestMenuItemCard";
import { GuestMenu } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cafeGuestUrl, type GuestMenuItem, type GuestMenuResponse } from "@/lib/qr";
import { cn } from "@/lib/utils";

type Filter = "all" | "photo" | "hidden" | "off" | "recommended";

const needsPhoto = (i: GuestMenuItem) => !i.photo_version && !i.legacy_image;

const FILTERS: Array<{ id: Filter; label: string; test: (i: GuestMenuItem) => boolean }> = [
  { id: "all", label: "All dishes", test: () => true },
  { id: "photo", label: "Need a photo", test: needsPhoto },
  { id: "hidden", label: "Hidden from guests", test: (i) => i.hidden },
  { id: "off", label: "Not available", test: (i) => !i.is_available },
  { id: "recommended", label: "Recommended", test: (i) => i.recommended },
];

/**
 * The owner's view of the QR menu: every dish as guests will see it, with its
 * photo, description, and switches for showing it to guests, selling it today
 * and recommending it. Names and prices stay on the Menu page.
 */
export default function GuestMenuPage() {
  const [data, setData] = useState<GuestMenuResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const load = useCallback(
    () =>
      GuestMenu.list()
        .then(setData)
        .catch((e: unknown) => {
          setFailed(true);
          toast.error(friendlyError(e, "Couldn't load the guest menu."));
        }),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  /** Put one changed item back into the list (after an edit or upload). */
  const replace = useCallback((item: GuestMenuItem) => {
    setData((prev) =>
      prev
        ? {
            ...prev,
            sections: prev.sections.map((s) => ({
              ...s,
              groups: s.groups.map((g) => ({ ...g, items: g.items.map((i) => (i.id === item.id ? item : i)) })),
            })),
          }
        : prev,
    );
  }, []);

  const all = useMemo(() => data?.sections.flatMap((s) => s.groups.flatMap((g) => g.items)) ?? [], [data]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.id, all.filter(f.test).length])) as Record<Filter, number>, [all]);
  const onMenu = all.filter((i) => i.is_available && !i.hidden).length;
  const withPhoto = all.length - counts.photo;

  const q = query.trim().toLowerCase();
  const test = FILTERS.find((f) => f.id === filter)!.test;
  const groups = useMemo(
    () =>
      (data?.sections ?? []).flatMap((s) =>
        s.groups
          .map((g) => ({
            key: g.key,
            name: g.name,
            section: s.name,
            items: g.items.filter((i) => test(i) && (!q || i.name.toLowerCase().includes(q) || (i.description ?? "").toLowerCase().includes(q))),
          }))
          .filter((g) => g.items.length > 0),
      ),
    [data, test, q],
  );

  const guestLink = data?.cafe_token ? cafeGuestUrl(data.cafe_token) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={<Link href="/dashboard/menu">Menu</Link>}
        title="Guest menu"
        description={
          <>
            What guests see when they scan your QR code. Every change reaches their phones straight away. Names and prices are on the{" "}
            <Link href="/dashboard/menu" className="font-medium text-primary underline-offset-4 hover:underline">
              Menu page
            </Link>
            .
          </>
        }
        action={
          guestLink ? (
            <Button variant="outline" asChild>
              <a href={guestLink} target="_blank" rel="noreferrer">
                <ExternalLinkIcon /> See it as a guest
              </a>
            </Button>
          ) : null
        }
      />

      {!data ? (
        failed ? (
          <div className="rounded-card bg-card shadow-soft p-10 text-center">
            <p className="text-muted-foreground">The guest menu didn&apos;t load.</p>
            <Button
              className="mt-4"
              onClick={() => {
                setFailed(false);
                void load();
              }}>
              Try again
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <Skeleton className="h-10 w-full max-w-xl rounded-full" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-96 rounded-2xl" />
              ))}
            </div>
          </div>
        )
      ) : all.length === 0 ? (
        <div className="rounded-card border border-dashed border-border bg-card p-12 text-center">
          <UtensilsCrossedIcon className="mx-auto size-8 text-muted-foreground" />
          <p className="mt-3 font-medium text-foreground">Your menu is empty</p>
          <p className="mt-1 text-sm text-muted-foreground">Add your dishes and drinks on the Menu page first.</p>
          <Button className="mt-5" asChild>
            <Link href="/dashboard/menu">Go to the Menu page</Link>
          </Button>
        </div>
      ) : (
        <>
          {/* Overview */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <p className="text-sm text-muted-foreground">Guests can order</p>
              <p className="text-kpi text-foreground tabular-nums">
                {onMenu}
                <span className="text-base font-normal text-muted-foreground">{" "}{t("of {allCount}", { allCount: all.length })}</span>
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <p className="text-sm text-muted-foreground">Dishes with a photo</p>
              <p className="text-kpi text-foreground tabular-nums">
                {withPhoto}
                <span className="text-base font-normal text-muted-foreground">{" "}{t("of {allCount}", { allCount: all.length })}</span>
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                <div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${(withPhoto / all.length) * 100}%` }} />
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <p className="text-sm text-muted-foreground">Recommended</p>
              <p className="text-kpi text-foreground tabular-nums">{counts.recommended}</p>
              <p className="text-xs text-muted-foreground">Shown first, with a badge.</p>
            </div>
          </div>

          {counts.photo > 0 ? (
            <p className="flex items-start gap-2.5 rounded-xl bg-highlight/50 px-4 py-3 text-sm text-highlight-foreground">
              <CameraIcon className="mt-px size-4 shrink-0" />
              <span>
                <span className="font-medium">
                  {tn(counts.photo, "{n} dish has no photo yet.", "{n} dishes have no photo yet.")}
                </span>{" "}
                Guests choose faster when they can see the food. Tap “Add a photo” on a dish, or drop a picture on it.
              </span>
            </p>
          ) : null}

          {/* Filters + search */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Show">
              {FILTERS.map((f) => {
                const on = filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setFilter(f.id)}
                    className={cn(
                      "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none",
                      on ? "border-foreground bg-foreground text-background" : "border-border bg-card text-foreground hover:bg-row-hover",
                    )}>
                    {f.label}
                    <span className={cn("rounded-full px-1.5 text-xs tabular-nums", on ? "bg-background/20" : "bg-secondary text-muted-foreground")}>
                      {counts[f.id]}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="relative w-full lg:w-72">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a dish" className="rounded-full pr-9 pl-9" aria-label="Find a dish" />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear"
                  className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground">
                  <XIcon className="size-4" />
                </button>
              ) : null}
            </div>
          </div>

          {groups.length === 0 ? (
            <div className="rounded-card border border-dashed border-border p-10 text-center text-muted-foreground">
              {q ? `No dish matches “${query.trim()}”.` : "Nothing here right now."}
            </div>
          ) : (
            groups.map((g) => (
              <section key={g.key} className="space-y-3" aria-labelledby={`g-${g.key}`}>
                <h2 id={`g-${g.key}`} className="flex items-baseline gap-2 text-section text-foreground">
                  {g.name}
                  <span className="text-sm font-normal text-muted-foreground">
                    {g.section !== g.name ? `${g.section} · ` : ""}
                    {g.items.length}
                  </span>
                </h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                  {g.items.map((item) => (
                    <GuestMenuItemCard key={item.id} item={item} cafeToken={data.cafe_token} onChange={replace} />
                  ))}
                </div>
              </section>
            ))
          )}
        </>
      )}
    </div>
  );
}
