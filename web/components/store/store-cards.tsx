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
import type { Tone } from "@/components/layout/sidebar/nav-data";
import type { PlaceStats, StockItem, StockPlace } from "@/lib/inventory/stock";
import { qtyText, statusTone, stockStatus, type StoreLink } from "./store-theme";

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

// ── item card (Inventory) ────────────────────────────────────────────────

export type ItemPlaceLine = { place: StockPlace; tone: Tone; qty: number };

function StatusPill({ qty, min }: { qty: number; min: unknown }) {
  const s = statusTone[stockStatus(qty, min)];
  return (
    <span className={cn("inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold", s.pill)}>
      {s.label}
    </span>
  );
}

/** How full the item is next to its warning level (full bar = twice the level). */
function LevelBar({ qty, min }: { qty: number; min: number }) {
  if (!(min > 0)) return null;
  const pct = Math.max(qty > 0 ? 4 : 0, Math.min(100, (qty / (min * 2)) * 100));
  return (
    <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
      <div
        className={cn("h-full rounded-full transition-[width] duration-500", statusTone[stockStatus(qty, min)].bar)}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function ItemCard({
  item,
  tone,
  qty,
  places,
  onAdd,
  onChange,
  onChangeAt,
  onEdit,
  onDelete,
}: {
  item: StockItem;
  tone: Tone;
  /** Amount shown big: at the picked place, or in all places together. */
  qty: number;
  /** "All places" view: how much is in each place (tap one to change it). */
  places?: ItemPlaceLine[];
  /** Add more of it (the storekeeper's only action). */
  onAdd?: () => void;
  onChange?: () => void;
  onChangeAt?: (place: StockPlace) => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const pieces = Math.max(1, Number(item.pieces_per_unit || 1));
  const bigUnit = pieces > 1 && item.unit && item.unit !== item.base_unit;
  const min = Number(item.min_quantity || 0);

  return (
    <article aria-label={item.name} className="flex flex-col overflow-hidden rounded-card bg-card shadow-soft">
      <header className={cn("flex items-center gap-3 px-5 pt-5 pb-4", tone.tile)}>
        <span
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-2xl text-lg font-semibold text-white uppercase",
            tone.bold,
          )}>
          {item.name.trim().charAt(0) || "?"}
        </span>
        <div className="min-w-0">
          <h3 className="truncate leading-tight font-semibold text-foreground" title={item.name}>
            {item.name}
          </h3>
          <p className={cn("mt-0.5 truncate text-xs font-medium", tone.ink)}>
            {bigUnit ? `1 ${item.unit} = ${qtyText(pieces)} ${item.base_unit}` : item.base_unit || item.unit}
          </p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-3 px-5 py-4">
        <div className="flex items-end justify-between gap-2">
          <p className="min-w-0">
            <span className="text-3xl leading-none font-semibold text-foreground tabular-nums">{qtyText(qty)}</span>{" "}
            <span className="text-sm font-medium text-muted-foreground">{item.base_unit}</span>
          </p>
          <StatusPill qty={qty} min={min} />
        </div>
        <LevelBar qty={qty} min={min} />
        {min > 0 && (
          <p className="text-xs text-muted-foreground">
            Warn below {qtyText(min)} {item.base_unit}
          </p>
        )}

        {places && places.length > 0 && (
          <ul className="space-y-1.5">
            {places.map((p) => (
              <li key={p.place.id}>
                <button
                  type="button"
                  onClick={() => onChangeAt?.(p.place)}
                  aria-label={`Change ${item.name} in ${p.place.name}`}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm outline-none",
                    "transition-[filter] hover:brightness-95 focus-visible:ring-4 focus-visible:ring-ring",
                    p.tone.tile,
                  )}>
                  <span className={cn("size-2.5 shrink-0 rounded-full", p.tone.dot)} />
                  <span className={cn("min-w-0 flex-1 truncate font-medium", p.tone.ink)}>{p.place.name}</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {qtyText(p.qty)} <span className="text-xs font-medium text-muted-foreground">{item.base_unit}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {(onAdd || onChange || onEdit || onDelete) && (
        <footer className="flex items-center gap-1 bg-muted/40 px-3 py-2">
          {onAdd && (
            <Button size="sm" className={cn("text-white shadow-none", tone.bold)} onClick={onAdd}>
              <PlusIcon />
              Add
            </Button>
          )}
          {onChange && (
            <Button
              size="sm"
              variant={onAdd ? "ghost" : "default"}
              className={onAdd ? tone.ink : cn("text-white shadow-none", tone.bold)}
              onClick={onChange}>
              Change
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
  onDelete?: () => void;
}) {
  return (
    <article
      aria-label={place.name}
      className={cn(
        "group relative flex min-h-52 flex-col justify-between gap-6 overflow-hidden rounded-card p-6 text-white shadow-soft",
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
          {place.is_default && (
            <span className="mr-1 rounded-full bg-white/25 px-3 py-1 text-xs font-semibold">Main</span>
          )}
          {onEdit && (
            <button
              type="button"
              aria-label={`Edit ${place.name}`}
              title="Edit"
              onClick={onEdit}
              className="relative z-10 grid size-9 place-items-center rounded-full bg-white/15 outline-none transition-colors hover:bg-white/30 focus-visible:ring-2 focus-visible:ring-white">
              <PencilIcon className="size-4" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              aria-label={`Delete ${place.name}`}
              title="Delete"
              onClick={onDelete}
              className="relative z-10 grid size-9 place-items-center rounded-full bg-white/15 outline-none transition-colors hover:bg-white/30 focus-visible:ring-2 focus-visible:ring-white">
              <Trash2Icon className="size-4" />
            </button>
          )}
        </div>
      </div>

      <div className="pointer-events-none relative space-y-3">
        <div>
          <h3 className="truncate text-2xl leading-tight font-semibold text-white" title={place.name}>
            {place.name}
          </h3>
          <p className="text-sm text-white/85">{place.description || placeTypeLabel(place.location_type)}</p>
        </div>
        {stats && (
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <span className="rounded-full bg-white/20 px-3 py-1 tabular-nums">
              {stats.totalItems} {stats.totalItems === 1 ? "item" : "items"}
            </span>
            {stats.lowStock > 0 ? (
              <span className="rounded-full bg-white px-3 py-1 text-[#a46800] tabular-nums">{stats.lowStock} running low</span>
            ) : (
              stats.totalItems > 0 && <span className="rounded-full bg-white/20 px-3 py-1">All good</span>
            )}
          </div>
        )}
        <span className="inline-flex items-center gap-1 text-sm font-semibold text-white/90">
          Open
          <ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-1" />
        </span>
      </div>
    </article>
  );
}
