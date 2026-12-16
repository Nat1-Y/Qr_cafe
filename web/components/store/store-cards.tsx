"use client";

import { createElement } from "react";
import Link from "next/link";

import {
  ArrowRightIcon,
  ChefHatIcon,
  CoffeeIcon,
  MapPinIcon,
  PencilIcon,
  PlusIcon,
  SnowflakeIcon,
  StoreIcon,
  Trash2Icon,
  WarehouseIcon,
  type IconType,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { humanize } from "@/lib/format";
import { t, tn } from "@/lib/i18n";
import type { Tone } from "@/components/layout/sidebar/nav-data";
import { bottleSize, inBottles, type PlaceStats, type StockItem, type StockPlace } from "@/lib/inventory/stock";
import { qtyText, statusTone, stockStatus, unitWord, type StoreLink } from "./store-theme";

// ── big section card (Store overview, Store management) ─────────────────

/** A bold, solid card that opens one Store section. */
export function SectionCard({
  link,
  value,
  detail,
}: {
  link: StoreLink;
  /** Big line, e.g. "42 items". */
  value?: React.ReactNode;
  /** Small line under it, e.g. "3 running low". */
  detail?: React.ReactNode;
}) {
  return (
    <Link
      href={link.href}
      className={cn(
        "group relative flex min-h-48 flex-col justify-between overflow-hidden rounded-card p-6 text-white outline-none",
        "shadow-soft transition-[transform,filter] duration-300 ease-out hover:brightness-110 motion-safe:hover:-translate-y-0.5",
        "focus-visible:ring-4 focus-visible:ring-ring",
        link.tone.bold,
      )}>
      {/* soft light circle in the corner */}
      <span aria-hidden className="pointer-events-none absolute -top-10 -right-10 size-40 rounded-full bg-white/10" />
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-12 place-items-center rounded-2xl bg-white/20">
          <link.icon className="size-6" />
        </span>
        <ArrowRightIcon className="size-5 opacity-70 transition-transform group-hover:translate-x-1" />
      </div>
      <div className="space-y-1">
        <p className="text-lg leading-tight font-semibold">{link.title}</p>
        {value != null && <p className="text-[28px] leading-none font-semibold tabular-nums">{value}</p>}
        {detail && <p className="text-sm text-white/85">{detail}</p>}
      </div>
    </Link>
  );
}

// ── small number tile ────────────────────────────────────────────────────

export function StoreStat({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  icon: IconType;
  tone: Pick<Tone, "tile" | "ink" | "bold">;
}) {
  return (
    <div className={cn("flex items-center gap-3 rounded-card p-4 sm:gap-4 sm:p-5", tone.tile)}>
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-2xl text-white sm:size-11", tone.bold)}>
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className={cn("truncate text-xs font-medium sm:text-sm", tone.ink)}>{label}</p>
        <p className="text-2xl leading-tight font-semibold text-foreground tabular-nums">{value}</p>
      </div>
    </div>
  );
}

// ── item card (one store) ────────────────────────────────────────────────

/** One item: its name, how much is left, and two big buttons. */
export function ItemCard({
  item,
  tone,
  qty,
  onAdd,
  onEdit,
  onDelete,
}: {
  item: StockItem;
  /** The store's colour. */
  tone: Tone;
  /** Amount in this store. */
  qty: number;
  /** Add more of it (managers only). */
  onAdd?: () => void;
  onEdit?: () => void;
  /** Only for people who may delete but not edit; others delete inside Edit. */
  onDelete?: () => void;
}) {
  const pieces = Math.max(1, Number(item.pieces_per_unit || 1));
  const bigUnit = pieces > 1 && item.unit && item.unit !== item.base_unit;
  const status = stockStatus(qty, item.min_quantity);
  // Drinks kept by the shot: full bottles first, then the loose shots.
  const parts = inBottles(qty, bottleSize(item));
  const amounts: [number, string][] = parts
    ? [[parts.bottles, "bottle"], ...(parts.loose ? [[parts.loose, item.base_unit] as [number, string]] : [])]
    : [[qty, item.base_unit || item.unit]];

  return (
    <article aria-label={item.name} className="flex flex-col justify-between gap-5 rounded-card bg-card p-5 shadow-soft">
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <h3 data-no-translate className="min-w-0 text-lg leading-snug font-bold break-words text-foreground">
            {item.name}
          </h3>
          {/* Only said when something is wrong. */}
          {status !== "ok" && (
            <span
              className={cn(
                "inline-flex h-7 shrink-0 items-center rounded-full px-3 text-xs font-semibold",
                statusTone[status].pill,
              )}>
              {statusTone[status].label}
            </span>
          )}
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          {amounts.map(([n, unit], i) => (
            <span key={unit} className="whitespace-nowrap">
              {i > 0 && <span className={cn("mr-2 text-2xl font-bold", tone.ink)}>+</span>}
              <span className="text-4xl leading-none font-bold text-foreground tabular-nums">{qtyText(n)}</span>{" "}
              <span className="text-lg font-bold text-foreground">{unitWord(n, unit)}</span>
            </span>
          ))}
        </p>
        {bigUnit && (
          <div className="flex flex-wrap gap-2 text-base leading-snug font-bold tabular-nums">
            {/* What one bottle (or box) holds. */}
            <p className={cn("rounded-2xl px-3.5 py-2", tone.tile, tone.ink)}>
              {`1 ${unitWord(1, item.unit)} = ${qtyText(pieces)} ${unitWord(pieces, item.base_unit)}`}
            </p>
            {/* All of it in shots; with no full bottle the big number already says so. */}
            {parts && parts.bottles > 0 && (
              <p className="rounded-2xl bg-muted px-3.5 py-2 text-foreground">
                {`${qtyText(qty)} ${unitWord(qty, item.base_unit)}`}
              </p>
            )}
          </div>
        )}
      </div>

      {(onAdd || onEdit || onDelete) && (
        <div className="flex gap-2">
          {onAdd && (
            <Button className={cn("h-12 flex-1 text-base text-white shadow-none", tone.bold)} onClick={onAdd}>
              <PlusIcon />
              Add
            </Button>
          )}
          {onEdit && (
            <Button variant="ghost" className={cn("h-12 flex-1 text-base", tone.tile, tone.ink)} onClick={onEdit}>
              <PencilIcon />
              Edit
            </Button>
          )}
          {onDelete && (
            <Button variant="destructive" className="h-12 flex-1 text-base" onClick={onDelete}>
              <Trash2Icon />
              Delete
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

// ── place card (Store locations, overview) ───────────────────────────────

export type PlaceWithNote = StockPlace & { description?: string | null };

/** An icon that fits the location: its name first (bar, kitchen), then its type. */
function placeIcon(place: Pick<StockPlace, "name" | "slug" | "location_type">): IconType {
  const term = `${place.name} ${place.slug ?? ""}`.toLowerCase();
  if (/barista|bar|coffee|cafe/.test(term)) return CoffeeIcon;
  if (/kitchen|chef|food/.test(term)) return ChefHatIcon;
  if (/fridge|freezer|cold/.test(term)) return SnowflakeIcon;
  switch (place.location_type) {
    case "storage":
      return WarehouseIcon;
    case "prep_station":
      return ChefHatIcon;
    case "retail":
      return StoreIcon;
    case "cold_storage":
      return SnowflakeIcon;
    default:
      return MapPinIcon;
  }
}

/** The place icon, drawn at the size given. */
export function PlaceIcon({ place, className }: { place: Pick<StockPlace, "name" | "slug" | "location_type">; className?: string }) {
  return createElement(placeIcon(place), { className });
}

export const placeTypeLabel = (t: string) => humanize(t);

export function PlaceCard({
  place,
  tone,
  stats,
  href,
  onEdit,
  onDelete,
}: {
  place: PlaceWithNote;
  tone: Tone;
  stats?: PlaceStats;
  /** Where "See items" goes. */
  href?: string;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  return (
    <article aria-label={place.name} className="flex flex-col overflow-hidden rounded-card bg-card shadow-soft">
      <header className={cn("relative flex items-center gap-4 overflow-hidden p-5 text-white", tone.bold)}>
        <span aria-hidden className="pointer-events-none absolute -top-8 -right-8 size-28 rounded-full bg-white/10" />
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/20">
          <PlaceIcon place={place} className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-lg leading-tight font-semibold text-white" title={place.name}>
            {place.name}
          </h3>
          <p className="text-sm text-white/85">{placeTypeLabel(place.location_type)}</p>
        </div>
        {place.is_default && (
          <span className="shrink-0 rounded-full bg-white/25 px-3 py-1 text-xs font-semibold">Main</span>
        )}
      </header>

      <div className="flex flex-1 flex-col gap-3 p-5">
        {place.description && <p className="text-sm text-muted-foreground">{place.description}</p>}
        {stats && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className={cn("rounded-2xl px-2 py-3", tone.tile)}>
              <p className="text-xl font-semibold text-foreground tabular-nums">{stats.totalItems}</p>
              <p className={cn("text-xs font-medium", tone.ink)}>Items</p>
            </div>
            <div className="rounded-2xl bg-[#e1f6ee] px-2 py-3">
              <p className="text-xl font-semibold text-foreground tabular-nums">{stats.inStock}</p>
              <p className="text-xs font-medium text-[#17855c]">In stock</p>
            </div>
            <div className={cn("rounded-2xl px-2 py-3", stats.lowStock > 0 ? "bg-[#fdf1d6]" : "bg-muted/60")}>
              <p className="text-xl font-semibold text-foreground tabular-nums">{stats.lowStock}</p>
              <p className={cn("text-xs font-medium", stats.lowStock > 0 ? "text-[#a46800]" : "text-muted-foreground")}>
                Running low
              </p>
            </div>
          </div>
        )}
      </div>

      {(href || onEdit || onDelete) && (
        <footer className="flex items-center gap-1 bg-muted/40 px-3 py-2">
          {href && (
            <Button variant="ghost" size="sm" className={tone.ink} asChild>
              <Link href={href}>
                See items
                <ArrowRightIcon />
              </Link>
            </Button>
          )}
          <span className="flex-1" />
          {onEdit && (
            <Button variant="ghost" size="icon-sm" aria-label="Edit" title="Edit" onClick={onEdit}>
              <PencilIcon />
            </Button>
          )}
          {onDelete && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Delete"
              title="Delete"
              className="text-destructive hover:bg-destructive/10"
              onClick={onDelete}>
              <Trash2Icon />
            </Button>
          )}
        </footer>
      )}
    </article>
  );
}

// ── store tile (Store locations) ─────────────────────────────────────────

/** A bold, solid card for one store. The whole card opens the store. */
export function StoreTile({
  place,
  tone,
  stats,
  href,
  onEdit,
  onDelete,
}: {
  place: PlaceWithNote;
  tone: Tone;
  stats?: PlaceStats;
  href: string;
  onEdit?: () => void;
  /** Only for people who may delete but not edit; others delete inside Edit. */
  onDelete?: () => void;
}) {
  return (
    <article
      aria-label={place.name}
      className={cn(
        "group relative flex min-h-44 flex-col justify-between gap-6 overflow-hidden rounded-card p-6 text-white shadow-soft",
        "transition-[transform,filter] duration-300 ease-out hover:brightness-110 motion-safe:hover:-translate-y-0.5",
        "focus-within:ring-4 focus-within:ring-ring",
        tone.bold,
      )}>
      <span aria-hidden className="pointer-events-none absolute -top-12 -right-12 size-44 rounded-full bg-white/10" />
      <span aria-hidden className="pointer-events-none absolute -bottom-16 -left-10 size-36 rounded-full bg-white/5" />

      {/* The whole card is the link; the small buttons sit above it. */}
      <Link href={href} aria-label={`Open ${place.name}`} className="absolute inset-0 z-0 rounded-card outline-none" />

      <div className="pointer-events-none relative flex items-start justify-between gap-3">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/20">
          <PlaceIcon place={place} className="size-7" />
        </span>
        <div className="pointer-events-auto flex items-center gap-1">
          {onEdit && (
            <button
              type="button"
              aria-label={`Edit ${place.name}`}
              title="Edit"
              onClick={onEdit}
              className="relative z-10 grid size-11 place-items-center rounded-full bg-white/15 outline-none transition-colors hover:bg-white/30 focus-visible:ring-2 focus-visible:ring-white">
              <PencilIcon className="size-5" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              aria-label={`Delete ${place.name}`}
              title="Delete"
              onClick={onDelete}
              className="relative z-10 grid size-11 place-items-center rounded-full bg-white/15 outline-none transition-colors hover:bg-white/30 focus-visible:ring-2 focus-visible:ring-white">
              <Trash2Icon className="size-5" />
            </button>
          )}
        </div>
      </div>

      <div className="pointer-events-none relative space-y-3">
        <h3
          data-no-translate
          className="truncate text-2xl leading-tight font-semibold text-white"
          title={place.name}>
          {place.name}
        </h3>
        {stats && (
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold tabular-nums">
            <span className="rounded-full bg-white/20 px-3 py-1">{tn(stats.totalItems, "{n} item", "{n} items")}</span>
            {stats.lowStock > 0 && (
              <span className="rounded-full bg-white px-3 py-1 text-[#a46800]">
                {t("{n} running low", { n: stats.lowStock })}
              </span>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
