"use client";

import { t as tx, tn } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  CheckCircle2Icon,
  ClockIcon,
  PackageIcon,
  PlusIcon,
  XIcon,
} from "@/components/icons";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DataTable, type Column } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { Inventory, StockLocations } from "@/lib/resources";
import { shortDate, humanize } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import { StoreStat } from "@/components/store/store-cards";
import { moveStatus, placeTones } from "@/components/store/store-theme";

type Line = { inventory_item_id: string; quantity: string };
type TransferItem = {
  id: string;
  inventory_item_id: string;
  item_name?: string | null;
  base_unit?: string | null;
  quantity: number;
  received_as_name?: string | null;
  received_quantity?: number | null;
};
type Transfer = {
  id: string;
  from_location_id: string;
  to_location_id: string;
  from_location_name?: string | null;
  to_location_name?: string | null;
  status: string;
  notes?: string | null;
  created_by_name?: string | null;
  received_by_name?: string | null;
  received_at?: string | null;
  created_at: string;
  item_count: number;
  total_quantity: number;
  items: TransferItem[];
};

const PAGE_SIZE = 12;

const selectClass =
  "h-10 w-full rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50";

// Only used for search; the moves are drawn as cards.
const columns: Column<Transfer>[] = [
  { key: "route", label: "From → to", searchValue: (t) => `${t.from_location_name ?? ""} ${t.to_location_name ?? ""}` },
];

function PlaceChip({ name, tone }: { name?: string | null; tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold",
        tone ? cn(tone.tile, tone.ink) : "bg-muted text-muted-foreground",
      )}>
      <span className={cn("size-2 shrink-0 rounded-full", tone?.dot ?? "bg-muted-foreground")} />
      <span className="truncate">{name ?? "—"}</span>
    </span>
  );
}

function MoveCard({ t, placeTone }: { t: Transfer; placeTone: Record<string, Tone> }) {
  const status = moveStatus[t.status] ?? { label: humanize(t.status), pill: "bg-muted text-muted-foreground" };
  const names = (t.items ?? []).map((i) => i.item_name).filter(Boolean) as string[];
  return (
    <article aria-label={`${t.from_location_name ?? ""} to ${t.to_location_name ?? ""}`} className="flex flex-col overflow-hidden rounded-card bg-card shadow-soft">
      <div className="flex flex-1 flex-col gap-4 p-5">
        <span className={cn("self-start rounded-full px-3 py-1 text-xs font-semibold", status.pill)}>{status.label}</span>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <PlaceChip name={t.from_location_name} tone={placeTone[t.from_location_id]} />
          <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" />
          <PlaceChip name={t.to_location_name} tone={placeTone[t.to_location_id]} />
        </div>

        <div>
          <p className="text-2xl leading-tight font-semibold text-foreground tabular-nums">
            {tn(t.item_count, "{n} item", "{n} items")}
          </p>
          {names.length > 0 && (
            <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
              {names.slice(0, 4).join(", ")}
              {names.length > 4 && ` +${names.length - 4}`}
            </p>
          )}
        </div>

        <div className="space-y-0.5 text-xs text-muted-foreground">
          <p>
            {t.created_by_name
                ? tx("Sent {date} by {name}", { date: shortDate(t.created_at), name: t.created_by_name })
                : tx("Sent {date}", { date: shortDate(t.created_at) })}
          </p>
          {t.received_by_name && (
            <p>
              Received {shortDate(t.received_at)} by {t.received_by_name}
            </p>
          )}
        </div>
      </div>
      <footer className="flex bg-muted/40 px-3 py-2">
        <Button variant="ghost" size="sm" className="text-primary" asChild>
          <Link href={`/dashboard/inventory/transfers/${t.id}`}>
            View
            <ArrowRightIcon />
          </Link>
        </Button>
      </footer>
    </article>
  );
}

export default function TransfersPage() {
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [count, setCount] = useState(0);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [lines, setLines] = useState<Line[]>([{ inventory_item_id: "", quantity: "" }]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const reload = useCallback(() => {
    setLoading(true);
    const params: Record<string, any> = { page: page + 1, limit: PAGE_SIZE };
    if (debouncedSearch) params.search = debouncedSearch;
    if (statusFilter) params.status = statusFilter;
    return Inventory.transfers(params)
      .then((res) => {
        setTransfers(res.rows);
        setCount(res.count);
        setStats(res.stats as Record<string, number>);
      })
      .catch((e: any) => toast.error(friendlyError(e)))
      .finally(() => setLoading(false));
  }, [page, debouncedSearch, statusFilter]);

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    Promise.all([StockLocations.list(), Inventory.list()])
      .then(([l, i]) => {
        setLocations(l);
        setItems(i);
      })
      .catch((e: any) => toast.error(friendlyError(e)));
  }, []);

  const placeTone = useMemo(() => placeTones(locations), [locations]);

  async function submit() {
    const validLines = lines
      .filter((l) => l.inventory_item_id && Number(l.quantity) > 0)
      .map((l) => ({ inventory_item_id: l.inventory_item_id, quantity: Number(l.quantity) }));
    if (!from || !to || validLines.length === 0) {
      toast.error("Pick both locations and at least one item.");
      return;
    }
    try {
      await Inventory.createTransfer({ from_location_id: from, to_location_id: to, items: validLines });
      toast.success("Items moved");
      setOpen(false);
      setLines([{ inventory_item_id: "", quantity: "" }]);
      setFrom("");
      setTo("");
      await reload();
    } catch (e: any) {
      toast.error(friendlyError(e));
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Move items"
        action={
          <Button onClick={() => setOpen(true)}>
            <PlusIcon />
            Move items
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StoreStat label="All moves" value={stats.total ?? 0} icon={ArrowLeftRightIcon} tone={tones.sky} />
        <StoreStat label="Not received yet" value={stats.sent ?? 0} icon={ClockIcon} tone={tones.sun} />
        <StoreStat label="Received" value={stats.received ?? 0} icon={CheckCircle2Icon} tone={tones.mint} />
        <StoreStat
          label="Amount moved"
          value={(stats.total_quantity ?? 0).toLocaleString()}
          icon={PackageIcon}
          tone={tones.lilac}
        />
      </div>

      <DataTable<Transfer>
        columns={columns}
        rows={transfers}
        loading={loading}
        searchPlaceholder="Search by location or notes"
        server={{
          total: count,
          page,
          pageSize: PAGE_SIZE,
          onPageChange: setPage,
          onSearchChange: setSearch,
          onFilterChange: (key, value) => {
            setPage(0);
            if (key === "status") setStatusFilter(value);
          },
        }}
        emptyMessage="No moves yet."
        filters={[
          {
            key: "status",
            label: "Status",
            options: Object.entries(moveStatus).map(([value, s]) => ({ value, label: s.label })),
          },
        ]}
        renderCard={(t) => <MoveCard t={t} placeTone={placeTone} />}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move items</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="move-from">From</Label>
                <select id="move-from" className={selectClass} value={from} onChange={(e) => setFrom(e.target.value)}>
                  <option value="">—</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="move-to">To</Label>
                <select id="move-to" className={selectClass} value={to} onChange={(e) => setTo(e.target.value)}>
                  <option value="">—</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Items</Label>
              {lines.map((line, idx) => {
                const lineItem = items.find((i) => i.id === line.inventory_item_id);
                const link = lineItem?.transfer_link;
                const linkFactor = Math.max(1, Number(link?.conversion_factor) || 1);
                const received = (Number(line.quantity) || 0) * linkFactor;
                return (
                  <div key={idx} className="space-y-1">
                    <div className="flex gap-2">
                      <select
                        className={cn(selectClass, "flex-1")}
                        aria-label="Item"
                        value={line.inventory_item_id}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].inventory_item_id = e.target.value;
                          setLines(next);
                        }}>
                        <option value="">Pick an item</option>
                        {items.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.name}
                          </option>
                        ))}
                      </select>
                      <Input
                        type="number"
                        className="w-24"
                        placeholder="How many"
                        aria-label="How many"
                        value={line.quantity}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].quantity = e.target.value;
                          setLines(next);
                        }}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Remove line"
                        onClick={() => setLines(lines.filter((_, i) => i !== idx))}>
                        <XIcon />
                      </Button>
                    </div>
                    {link && (
                      <p className="text-xs text-primary">
                        Pack — the other location gets <strong>{link.target_item_name ?? "the item inside"}</strong>
                        {received > 0 ? <> (+{received})</> : <> (×{linkFactor})</>}
                      </p>
                    )}
                  </div>
                );
              })}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLines([...lines, { inventory_item_id: "", quantity: "" }])}>
                <PlusIcon />
                Add item
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit}>Move items</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
