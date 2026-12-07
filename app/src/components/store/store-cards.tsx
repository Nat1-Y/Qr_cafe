import React, { createElement } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Coffee,
  History,
  MapPin,
  Pencil,
  Snowflake,
  Store,
  Trash2,
  Warehouse,
  type IconType,
} from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { humanize } from '@/lib/format';
import type { PlaceStats, StockItemLike, StorePlace } from './store-stock';
import {
  manageSection,
  manageTools,
  qtyText,
  statusTone,
  stockStatus,
  storeSections,
  type StoreLink,
  type Tone,
} from './store-theme';

// ── Store tabs (top of every Store page) ─────────────────────────────────

function TabPill({ link, active }: { link: StoreLink; active: boolean }) {
  return (
    <Link
      to={link.href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold outline-none transition-colors',
        'focus-visible:ring-4 focus-visible:ring-ring',
        active ? cn('text-white shadow-soft', link.tone.bold) : cn('hover:brightness-95', link.tone.tile, link.tone.ink),
      )}>
      <link.icon className="size-4" />
      {link.title}
    </Link>
  );
}

const inManagement = (path: string) =>
  path === manageSection.href || manageTools.some((t) => path === t.href || path.startsWith(t.href + '/'));

/** Coloured tabs to move between the Store sections. */
/** Form field without an outline, for Store dialogs. */
export const StoreInput = React.forwardRef<HTMLInputElement, React.ComponentProps<typeof Input>>(({ className, ...props }, ref) => (
  <Input ref={ref} className={cn('border-0 bg-muted/60 shadow-none focus-visible:border-0', className)} {...props} />
));
StoreInput.displayName = 'StoreInput';

export function StoreTabs() {
  const { pathname } = useLocation();
  const manage = inManagement(pathname);
  const activeKey = manage
    ? manageSection.key
    : storeSections.find((s) => s.key !== manageSection.key && pathname === s.href)?.key;

  return (
    <div className="space-y-2">
      <nav aria-label="Store" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {storeSections.map((s) => (
          <TabPill key={s.key} link={s} active={s.key === activeKey} />
        ))}
      </nav>
      {manage && (
        <nav aria-label="Store management" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {manageTools.map((t) => (
            <TabPill key={t.key} link={t} active={pathname === t.href} />
          ))}
        </nav>
      )}
    </div>
  );
}

/** Page frame for every Store page: tabs, then the page. */
export function StorePage({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-6 p-4 md:p-8">
      <StoreTabs />
      {children}
    </div>
  );
}

// ── big section card (Store overview, Store management) ─────────────────

export function SectionCard({ link, value, detail }: { link: StoreLink; value?: React.ReactNode; detail?: React.ReactNode }) {
  return (
    <Link
      to={link.href}
      className={cn(
        'group relative flex min-h-44 flex-col justify-between overflow-hidden rounded-card p-6 text-white outline-none',
        'shadow-soft transition-[transform,filter] duration-300 ease-out hover:brightness-110 motion-safe:hover:-translate-y-0.5',
        'focus-visible:ring-4 focus-visible:ring-ring',
        link.tone.bold,
      )}>
      <span aria-hidden className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-white/10" />
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-12 place-items-center rounded-2xl bg-white/20">
          <link.icon className="size-6" />
        </span>
        <ArrowRight className="size-5 opacity-70 transition-transform group-hover:translate-x-1" />
      </div>
      <div className="space-y-1">
        <p className="text-lg font-semibold leading-tight">{link.title}</p>
        {value != null && <p className="text-[28px] font-semibold leading-none tabular-nums">{value}</p>}
        {detail && <p className="text-sm text-white/85">{detail}</p>}
      </div>
    </Link>
  );
}

// ── small number tile ────────────────────────────────────────────────────

export function StoreStat({ label, value, icon: Icon, tone }: { label: string; value: React.ReactNode; icon: IconType; tone: Tone }) {
  return (
    <div className={cn('flex items-center gap-3 rounded-card p-4 sm:gap-4 sm:p-5', tone.tile)}>
      <span className={cn('grid size-9 shrink-0 place-items-center rounded-2xl text-white sm:size-11', tone.bold)}>
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className={cn('truncate text-xs font-medium sm:text-sm', tone.ink)}>{label}</p>
        <p className="text-2xl font-semibold leading-tight text-foreground tabular-nums">{value}</p>
      </div>
    </div>
  );
}

// ── item card (Inventory) ────────────────────────────────────────────────

export function StatusPill({ qty, min }: { qty: number; min: unknown }) {
  const s = statusTone[stockStatus(qty, min)];
  return <span className={cn('inline-flex h-7 shrink-0 items-center rounded-full px-3 text-xs font-semibold', s.pill)}>{s.label}</span>;
}

/** How full the item is next to its warning level (full bar = twice the level). */
function LevelBar({ qty, min }: { qty: number; min: number }) {
  if (!(min > 0)) return null;
  const pct = Math.max(qty > 0 ? 4 : 0, Math.min(100, (qty / (min * 2)) * 100));
  return (
    <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
      <div
        className={cn('h-full rounded-full transition-[width] duration-500', statusTone[stockStatus(qty, min)].bar)}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export type ItemPlaceLine = { place: StorePlace; tone: Tone; qty: number };

export function ItemCard({
  item,
  tone,
  qty,
  min,
  places,
  onChange,
  onChangeAt,
  onHistory,
  onEdit,
  onDelete,
}: {
  item: StockItemLike;
  tone: Tone;
  /** Amount shown big: in the picked location, or in all locations together. */
  qty: number;
  /** Warning level for that amount (0 = none). */
  min: number;
  /** "All locations" view: how much is in each one (tap one to change it). */
  places?: ItemPlaceLine[];
  onChange?: () => void;
  onChangeAt?: (place: StorePlace) => void;
  onHistory?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const pieces = Math.max(1, Number(item.pieces_per_unit || 1));
  const base = item.base_unit || item.unit || '';
  const bigUnit = pieces > 1 && item.unit && item.unit !== item.base_unit;

  return (
    <article aria-label={item.name} className="flex flex-col overflow-hidden rounded-card bg-card shadow-soft">
      <header className={cn('flex items-center gap-3 px-5 pb-4 pt-5', tone.tile)}>
        <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl text-lg font-semibold uppercase text-white', tone.bold)}>
          {item.name.trim().charAt(0) || '?'}
        </span>
        <div className="min-w-0">
          <h3 className="truncate font-semibold leading-tight text-foreground" title={item.name}>
            {item.name}
          </h3>
          <p className={cn('mt-0.5 truncate text-xs font-medium', tone.ink)}>
            {bigUnit ? `1 ${item.unit} = ${qtyText(pieces)} ${base}` : base}
          </p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-3 px-5 py-4">
        <div className="flex items-end justify-between gap-2">
          <p className="min-w-0">
            <span className="text-3xl font-semibold leading-none text-foreground tabular-nums">{qtyText(qty)}</span>{' '}
            <span className="text-sm font-medium text-muted-foreground">{base}</span>
          </p>
          <StatusPill qty={qty} min={min} />
        </div>
        <LevelBar qty={qty} min={min} />
        {min > 0 && (
          <p className="text-xs text-muted-foreground">
            Warn below {qtyText(min)} {base}
          </p>
        )}

        {places && places.length > 0 && (
          <ul className="space-y-1.5">
            {places.map((p) => (
              <li key={String(p.place.id)}>
                <button
                  type="button"
                  onClick={() => onChangeAt?.(p.place)}
                  aria-label={`Change ${item.name} in ${p.place.name}`}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm outline-none',
                    'transition-[filter] hover:brightness-95 focus-visible:ring-4 focus-visible:ring-ring',
                    p.tone.tile,
                  )}>
                  <span className={cn('size-2.5 shrink-0 rounded-full', p.tone.dot)} />
                  <span className={cn('min-w-0 flex-1 truncate font-medium', p.tone.ink)}>{p.place.name}</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {qtyText(p.qty)} <span className="text-xs font-medium text-muted-foreground">{base}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {(onChange || onHistory || onEdit || onDelete) && (
        <footer className="flex items-center gap-1 bg-muted/40 px-3 py-2">
          {onChange && (
            <Button size="sm" className={cn('text-white shadow-none hover:brightness-110', tone.bold)} onClick={onChange}>
              Change
            </Button>
          )}
          <span className="flex-1" />
          {onHistory && (
            <Button variant="ghost" size="icon-sm" aria-label="Item history" title="Item history" onClick={onHistory}>
              <History />
            </Button>
          )}
          {onEdit && (
            <Button variant="ghost" size="icon-sm" aria-label="Edit" title="Edit" onClick={onEdit}>
              <Pencil />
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
              <Trash2 />
            </Button>
          )}
        </footer>
      )}
    </article>
  );
}

// ── place card (Store locations, overview) ───────────────────────────────

/** An icon that fits the location: its name first (bar, kitchen), then its type. */
function placeIcon(place: Pick<StorePlace, 'name' | 'slug' | 'kind'>): IconType {
  const term = `${place.name} ${place.slug ?? ''}`.toLowerCase();
  if (/barista|bar|coffee|cafe/.test(term)) return Coffee;
  if (/kitchen|chef|food/.test(term)) return ChefHat;
  if (/fridge|freezer|cold/.test(term)) return Snowflake;
  switch (place.kind) {
    case 'storage':
      return Warehouse;
    case 'prep_station':
      return ChefHat;
    case 'retail':
      return Store;
    case 'cold_storage':
      return Snowflake;
    default:
      return MapPin;
  }
}

export function PlaceIcon({ place, className }: { place: Pick<StorePlace, 'name' | 'slug' | 'kind'>; className?: string }) {
  return createElement(placeIcon(place), { className });
}

export function PlaceCard({
  place,
  tone,
  stats,
  onOpen,
  onEdit,
  onDelete,
  deleteLabel = 'Delete',
}: {
  place: StorePlace;
  tone: Tone;
  stats?: PlaceStats;
  /** "See items". */
  onOpen?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
}) {
  return (
    <article aria-label={place.name} className={cn('flex flex-col overflow-hidden rounded-card bg-card shadow-soft', place.active === false && 'opacity-60')}>
      <header className={cn('relative flex items-center gap-4 overflow-hidden p-5 text-white', tone.bold)}>
        <span aria-hidden className="pointer-events-none absolute -right-8 -top-8 size-28 rounded-full bg-white/10" />
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/20">
          <PlaceIcon place={place} className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-lg font-semibold leading-tight text-white" title={place.name}>
            {place.name}
          </h3>
          <p className="text-sm text-white/85">{place.active === false ? 'Turned off' : humanize(place.kind || 'storage')}</p>
        </div>
        {place.is_default && <span className="shrink-0 rounded-full bg-white/25 px-3 py-1 text-xs font-semibold">Main</span>}
      </header>

      <div className="flex flex-1 flex-col gap-3 p-5">
        {place.description && <p className="text-sm text-muted-foreground">{place.description}</p>}
        {stats && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className={cn('rounded-2xl px-2 py-3', tone.tile)}>
              <p className="text-xl font-semibold text-foreground tabular-nums">{stats.totalItems}</p>
              <p className={cn('text-xs font-medium', tone.ink)}>Items</p>
            </div>
            <div className="rounded-2xl bg-[#e1f6ee] px-2 py-3">
              <p className="text-xl font-semibold text-foreground tabular-nums">{stats.inStock}</p>
              <p className="text-xs font-medium text-[#17855c]">In stock</p>
            </div>
            <div className={cn('rounded-2xl px-2 py-3', stats.lowStock > 0 ? 'bg-[#fdf1d6]' : 'bg-muted/60')}>
              <p className="text-xl font-semibold text-foreground tabular-nums">{stats.lowStock}</p>
              <p className={cn('text-xs font-medium', stats.lowStock > 0 ? 'text-[#a46800]' : 'text-muted-foreground')}>Running low</p>
            </div>
          </div>
        )}
      </div>

      {(onOpen || onEdit || onDelete) && (
        <footer className="flex items-center gap-1 bg-muted/40 px-3 py-2">
          {onOpen && (
            <Button variant="ghost" size="sm" className={tone.ink} onClick={onOpen}>
              See items
              <ArrowRight />
            </Button>
          )}
          <span className="flex-1" />
          {onEdit && (
            <Button variant="ghost" size="icon-sm" aria-label="Edit" title="Edit" onClick={onEdit}>
              <Pencil />
            </Button>
          )}
          {onDelete && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={deleteLabel}
              title={deleteLabel}
              className="text-destructive hover:bg-destructive/10"
              onClick={onDelete}>
              <Trash2 />
            </Button>
          )}
        </footer>
      )}
    </article>
  );
}

// ── small helpers ────────────────────────────────────────────────────────

export function SectionHead({ title, to, linkText }: { title: string; to?: string; linkText?: string }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      {to && (
        <Link to={to} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
          {linkText}
          <ArrowRight className="size-4" />
        </Link>
      )}
    </div>
  );
}

/** Location filter chip (also used for "All locations"). */
export function PlaceChip({ label, tone, active, onClick }: { label: string; tone?: Tone; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold outline-none transition-colors',
        'focus-visible:ring-4 focus-visible:ring-ring',
        active
          ? cn('text-white shadow-soft', tone?.bold ?? 'bg-primary')
          : cn('hover:brightness-95', tone ? cn(tone.tile, tone.ink) : 'bg-card text-foreground shadow-soft'),
      )}>
      {tone && <span className={cn('size-2.5 rounded-full', active ? 'bg-white' : tone.dot)} />}
      {label}
    </button>
  );
}

/** Empty or loading message, in a soft card. */
export function StoreNote({ children }: { children: React.ReactNode }) {
  return <div className="rounded-card bg-card p-8 text-center text-sm text-muted-foreground shadow-soft">{children}</div>;
}

/** Pill pager: Back · Page 2 of 5 · Next. */
export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-3">
      <Button variant="outline" size="sm" onClick={() => onPage(page - 1)} disabled={page <= 1}>
        <ChevronLeft />
        Back
      </Button>
      <span className="text-sm font-medium text-muted-foreground tabular-nums">
        Page {page} of {pages}
      </span>
      <Button variant="outline" size="sm" onClick={() => onPage(page + 1)} disabled={page >= pages}>
        Next
        <ChevronRight />
      </Button>
    </div>
  );
}
