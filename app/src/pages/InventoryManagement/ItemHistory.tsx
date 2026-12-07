import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowLeftRight, ArrowRight, Minus, Plus, ScrollText, TrendingDown, TrendingUp } from '@/components/icons';
import PageHeader from '@/components/layout/PageHeader';
import { SearchInput } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import api from '@/application';
import { cn, formatOrderNumber } from '@/lib/utils';
import { friendlyError } from '@/lib/errors';
import { Pager, StoreNote, StorePage, StoreStat } from '@/components/store/store-cards';
import type { ApiReply } from '@/components/store/store-stock';
import { HISTORY_TYPES, historyTone, historyTypeLabel, qtyText, tones } from '@/components/store/store-theme';

type Change = {
  id: string;
  item_name?: string | null;
  base_unit?: string | null;
  movement_type: string;
  location_name?: string | null;
  quantity_delta: number;
  quantity_after: number | null;
  transfer_id?: string | null;
  transfer_from_location_name?: string | null;
  transfer_to_location_name?: string | null;
  order_id?: string | null;
  order_number?: number | null;
  user_name?: string | null;
  created_at: string;
};

type RawLocation = { id: string; remoteId?: string; remote_id?: string; name: string };
type LedgerPage = { movements?: Change[]; count?: number; totalPages?: number; stats?: Record<string, number> };

const PAGE_SIZE = 24;

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const fieldClass =
  'h-10 rounded-full bg-card px-4 text-sm text-foreground shadow-soft outline-none focus-visible:ring-4 focus-visible:ring-ring';

function ChangeCard({ r }: { r: Change }) {
  const tone = historyTone[r.movement_type] ?? tones.sky;
  const delta = Number(r.quantity_delta) || 0;
  const up = delta > 0;
  return (
    <article aria-label={r.item_name ?? 'Change'} className="flex flex-col gap-4 rounded-card bg-card p-5 shadow-soft">
      <div className="flex items-start gap-3">
        <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl text-white', tone.bold)}>
          {up ? <Plus className="size-5" /> : <Minus className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold leading-tight text-foreground">{r.item_name ?? '—'}</h3>
          <p className={cn('mt-0.5 text-xs font-semibold', tone.ink)}>{historyTypeLabel(r.movement_type)}</p>
        </div>
        <p className={cn('shrink-0 text-xl font-semibold tabular-nums', up ? 'text-[#17855c]' : 'text-[#c23a5b]')}>
          {up ? '+' : '−'}
          {qtyText(Math.abs(delta))}
          <span className="ml-1 text-xs font-medium text-muted-foreground">{r.base_unit ?? ''}</span>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {r.location_name && <span className={cn('rounded-full px-2.5 py-1 font-semibold', tone.tile, tone.ink)}>{r.location_name}</span>}
        {r.quantity_after != null && (
          <span className="rounded-full bg-muted px-2.5 py-1 font-medium text-foreground">
            Left: {qtyText(Number(r.quantity_after))} {r.base_unit ?? ''}
          </span>
        )}
        {r.order_id && (
          <span className="rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">
            Order {formatOrderNumber({ order_number: r.order_number, id: String(r.order_id) })}
          </span>
        )}
        {r.transfer_id && (
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">
            <ArrowLeftRight className="size-3" />
            {r.transfer_from_location_name ?? '—'}
            <ArrowRight className="size-3" />
            {r.transfer_to_location_name ?? '—'}
          </span>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        {when(r.created_at)} · {r.user_name ?? 'System'}
      </p>
    </article>
  );
}

export const ItemHistory: React.FC = () => {
  const [rows, setRows] = useState<Change[]>([]);
  const [count, setCount] = useState(0);
  const [pages, setPages] = useState(0);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [type, setType] = useState('');
  const [locationId, setLocationId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    api.stockLocations
      .getAll(false)
      .then((res: ApiReply<{ locations?: RawLocation[] }>) => {
        const list = res?.data?.data?.locations ?? [];
        setLocations(list.map((l) => ({ id: String(l.remoteId ?? l.remote_id ?? l.id), name: l.name })));
      })
      .catch(() => setLocations([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res: ApiReply<LedgerPage> = await api.inventory.getLedger({
        page,
        limit: PAGE_SIZE,
        search: debounced,
        movement_type: type,
        location_id: locationId,
        date_from: dateFrom,
        date_to: dateTo,
      });
      const data = res?.data?.data ?? {};
      setRows(data.movements ?? []);
      setCount(Number(data.count ?? 0));
      setPages(Number(data.totalPages ?? 0));
      setStats(data.stats ?? {});
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't load item history. Please try again."));
    } finally {
      setLoading(false);
    }
  }, [page, debounced, type, locationId, dateFrom, dateTo]);

  useEffect(() => {
    load();
  }, [load]);

  const net = Number(stats.net_change ?? 0);
  const filter = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    set(e.target.value);
    setPage(1);
  };

  return (
    <StorePage>
      <PageHeader title="Item history" description={!dateFrom && !dateTo ? 'Last 30 days' : undefined} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StoreStat label="All changes" value={Number(stats.total_movements ?? count)} icon={ScrollText} tone={tones.sky} />
        <StoreStat label="Added" value={qtyText(Number(stats.total_in ?? 0))} icon={TrendingUp} tone={tones.mint} />
        <StoreStat label="Used" value={qtyText(Number(stats.total_out ?? 0))} icon={TrendingDown} tone={tones.rose} />
        <StoreStat label="Total change" value={qtyText(net)} icon={ArrowLeftRight} tone={net < 0 ? tones.rose : tones.lilac} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search items…" wrapperClassName="w-full sm:max-w-xs" />
        <select aria-label="Type" value={type} onChange={filter(setType)} className={fieldClass}>
          <option value="">All types</option>
          {HISTORY_TYPES.map((t) => (
            <option key={t} value={t}>
              {historyTypeLabel(t)}
            </option>
          ))}
        </select>
        <select aria-label="Location" value={locationId} onChange={filter(setLocationId)} className={fieldClass}>
          <option value="">All locations</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          From
          <input type="date" aria-label="From" value={dateFrom} onChange={filter(setDateFrom)} className={fieldClass} />
        </label>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          To
          <input type="date" aria-label="To" value={dateTo} onChange={filter(setDateTo)} className={fieldClass} />
        </label>
      </div>

      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-44 rounded-card" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <StoreNote>No changes yet.</StoreNote>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => (
            <ChangeCard key={r.id} r={r} />
          ))}
        </div>
      )}

      <Pager page={page} pages={pages} onPage={setPage} />
    </StorePage>
  );
};

export default ItemHistory;
