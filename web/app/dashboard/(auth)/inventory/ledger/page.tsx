"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  MinusIcon,
  PlusIcon,
  ScaleIcon,
  ScrollTextIcon,
  TrendingDownIcon,
  TrendingUpIcon,
} from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

import { DataTable, type Column } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { Inventory, StockLocations } from "@/lib/resources";
import { shortDate, humanize } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { tones } from "@/components/layout/sidebar/nav-data";
import { StoreStat } from "@/components/store/store-cards";
import { historyTone, qtyText } from "@/components/store/store-theme";

type LedgerEntry = {
  id: string;
  item_name?: string | null;
  base_unit?: string | null;
  movement_type: string;
  location_name?: string | null;
  quantity_delta: number;
  quantity_after: number | null;
  quantity_before: number | null;
  transfer_id?: string | null;
  transfer_from_location_name?: string | null;
  transfer_to_location_name?: string | null;
  order_id?: string | null;
  order_number?: number | null;
  notes?: string | null;
  user_name?: string | null;
  created_at: string;
};

// The kinds of change people can filter by (names come from the shared labels).
const TYPES = ["sale", "sale_reversal", "transfer_out", "transfer_in", "adjustment", "count", "initial"];
const typeLabel = (t: string) => (t === "count" ? "Stock count" : humanize(t));

const PAGE_SIZE = 24;

// Only used for search; the changes are drawn as cards.
const columns: Column<LedgerEntry>[] = [{ key: "item_name", label: "Item" }];

function ChangeCard({ r }: { r: LedgerEntry }) {
  const tone = historyTone[r.movement_type] ?? tones.sky;
  const up = r.quantity_delta > 0;
  return (
    <article aria-label={r.item_name ?? "Change"} className="flex flex-col gap-4 rounded-card bg-card p-5 shadow-soft">
      <div className="flex items-start gap-3">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl text-white", tone.bold)}>
          {up ? <PlusIcon className="size-5" /> : <MinusIcon className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate leading-tight font-semibold text-foreground">{r.item_name ?? "—"}</h3>
          <p className={cn("mt-0.5 text-xs font-semibold", tone.ink)}>{typeLabel(r.movement_type)}</p>
        </div>
        <p className={cn("shrink-0 text-xl font-semibold tabular-nums", up ? "text-[#17855c]" : "text-[#c23a5b]")}>
          {up ? "+" : "−"}
          {qtyText(Math.abs(r.quantity_delta))}
          <span className="ml-1 text-xs font-medium text-muted-foreground">{r.base_unit ?? ""}</span>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {r.location_name && (
          <span className={cn("rounded-full px-2.5 py-1 font-semibold", tone.tile, tone.ink)}>{r.location_name}</span>
        )}
        {r.quantity_after != null && (
          <span className="rounded-full bg-muted px-2.5 py-1 font-medium text-foreground">
            Left: {qtyText(Number(r.quantity_after))} {r.base_unit ?? ""}
          </span>
        )}
        {r.order_id && (
          <Link href={`/dashboard/orders?focus=${r.order_id}`} className="font-semibold text-primary hover:underline">
            Order #{r.order_number ?? "—"}
          </Link>
        )}
        {r.transfer_id && (
          <Link
            href={`/dashboard/inventory/transfers/${r.transfer_id}`}
            className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
            <ArrowLeftRightIcon className="size-3" />
            {r.transfer_from_location_name ?? "—"}
            <ArrowRightIcon className="size-3" />
            {r.transfer_to_location_name ?? "—"}
          </Link>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        {shortDate(r.created_at)} · {r.user_name ?? "System"}
      </p>
    </article>
  );
}

export default function ItemHistoryPage() {
  const [rows, setRows] = useState<LedgerEntry[]>([]);
  const [count, setCount] = useState(0);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [movementType, setMovementType] = useState("");
  const [locationId, setLocationId] = useState("");
  // A store page opens this on its own store (?place=<id>).
  useEffect(() => {
    const place = new URLSearchParams(window.location.search).get("place");
    if (place) setLocationId(place);
  }, []);
  const [dateFrom, setDateFrom] = useState<string | undefined>();
  const [dateTo, setDateTo] = useState<string | undefined>();

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    StockLocations.list()
      .then(setLocations)
      .catch((e: any) => toast.error(friendlyError(e)));
  }, []);

  const reload = useCallback(() => {
    setLoading(true);
    const params: Record<string, any> = { page: page + 1, limit: PAGE_SIZE };
    if (debouncedSearch) params.search = debouncedSearch;
    if (movementType) params.movement_type = movementType;
    if (locationId) params.location_id = locationId;
    if (dateFrom) params.date_from = dateFrom;
    if (dateTo) params.date_to = dateTo;
    return Inventory.ledger(params)
      .then((res) => {
        setRows(res.rows);
        setCount(res.count);
        setStats(res.stats as Record<string, number>);
      })
      .catch((e: any) => toast.error(friendlyError(e)))
      .finally(() => setLoading(false));
  }, [page, debouncedSearch, movementType, locationId, dateFrom, dateTo]);

  useEffect(() => {
    reload();
  }, [reload]);

  const net = stats.net_change ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Item history" />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StoreStat label="All changes" value={stats.total_movements ?? 0} icon={ScrollTextIcon} tone={tones.sky} />
        <StoreStat label="Added" value={(stats.total_in ?? 0).toLocaleString()} icon={TrendingUpIcon} tone={tones.mint} />
        <StoreStat label="Used" value={(stats.total_out ?? 0).toLocaleString()} icon={TrendingDownIcon} tone={tones.rose} />
        <StoreStat
          label="Total change"
          value={net.toLocaleString()}
          icon={ScaleIcon}
          tone={net < 0 ? tones.rose : tones.lilac}
        />
      </div>

      <DataTable<LedgerEntry>
        columns={columns}
        rows={rows}
        loading={loading}
        searchPlaceholder="Search items…"
        server={{
          total: count,
          page,
          pageSize: PAGE_SIZE,
          onPageChange: setPage,
          onSearchChange: setSearch,
          onFilterChange: (key, value) => {
            setPage(0);
            if (key === "movement_type") setMovementType(value);
            if (key === "location") setLocationId(value);
          },
          onRangeChange: (_key, range) => {
            setPage(0);
            setDateFrom(range.from);
            setDateTo(range.to);
          },
        }}
        emptyMessage="No changes yet."
        filters={[
          {
            key: "movement_type",
            label: "Type",
            options: TYPES.map((value) => ({ value, label: typeLabel(value) })),
          },
          {
            key: "location",
            label: "Location",
            options: locations.map((l) => ({ value: l.id, label: l.name })),
          },
        ]}
        dateFilters={[{ key: "created_at", label: "Date", getDate: (r) => r.created_at }]}
        renderCard={(r) => <ChangeCard r={r} />}
      />
    </div>
  );
}
