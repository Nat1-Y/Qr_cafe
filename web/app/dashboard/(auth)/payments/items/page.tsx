"use client";

import { useEffect, useMemo, useState } from "react";
import { Coffee, Coins, Download, ReceiptTextIcon, RefreshCw, TrendingUp } from "@/components/icons";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/page-header";
import { DateFilterBar, todayIso, type DateRange } from "@/components/date-filter-bar";
import { Orders, Payments, Menu, Inventory } from "@/lib/resources";
import { formatETB, humanize } from "@/lib/format";
import {
  exportItemsSoldPdf,
  getItemSubtotal,
  makeGetItemDepartment,
  makeIsPaidOrder,
  normalizeId,
  normalizeStatus,
} from "@/lib/reports";
import { friendlyError } from "@/lib/errors";

type AggregatedItemRow = {
  unit: string;
  item: string;
  qtySold: number;
  revenue: number;
  menuId: string | null;
};

/** What is left in the store for one item sold. null = not linked to the store. */
type LeftInStore = { qty: number; low: boolean } | null;

const nameKey = (s: unknown) => String(s ?? "").trim().toLowerCase();

// A business unit counts as "beverages" when its name looks drink-related;
// everything else is treated as food. Keyed off the menu item's main_category,
// which is branch-defined (e.g. bar / barista / coffee here, kitchen / cafe
// elsewhere) — so we classify by keyword instead of hardcoding unit names.
const BEVERAGE_UNIT_RE = /bar|barista|beverage|drink|juice|coffee|tea|soft/;
const isBeverageUnit = (unit: string) => BEVERAGE_UNIT_RE.test(unit);

const startOfLocalDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
const endOfLocalDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
};
const toDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

export default function PaymentsItemsPage() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [orders, setOrders] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  // Store numbers: how many can still be made (items with a recipe), and the
  // store items themselves (for items whose name matches a store item).
  const [availability, setAvailability] = useState<any[]>([]);
  const [storeItems, setStoreItems] = useState<any[]>([]);

  const [dateRange, setDateRange] = useState<DateRange>(() => ({ from: todayIso(), to: todayIso() }));
  const [viewingLabel, setViewingLabel] = useState("Today");
  const [unitFilter, setUnitFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"qty" | "money">("qty");
  const [search, setSearch] = useState("");

  const fetchData = async () => {
    const [ord, pay, menu, avail, store] = await Promise.all([
      // Organization orders settle on their own credit ledger, not as cash
      // sales — never count them toward this items-sold report.
      Orders.list({ exclude_organization: "1" }).catch(() => []),
      Payments.history().catch(() => []),
      Menu.items().catch(() => []),
      // People who may not read the store just get no "Left in store" numbers.
      Inventory.menuAvailability().catch(() => []),
      Inventory.list().catch(() => []),
    ]);
    setOrders(Array.isArray(ord) ? ord : []);
    setPayments(Array.isArray(pay) ? pay : []);
    setMenuItems(Array.isArray(menu) ? menu : []);
    setAvailability(Array.isArray(avail) ? avail : []);
    setStoreItems(Array.isArray(store) ? store : []);
  };

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        await fetchData();
      } catch (e: any) {
        toast.error(friendlyError(e, "Couldn't load items sold. Please try again."));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchData();
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't refresh. Please try again."));
    } finally {
      setRefreshing(false);
    }
  };

  const handleExportPdf = () => {
    try {
      exportItemsSoldPdf(itemsRows.map((r) => ({ ...r, left: leftFor(r)?.qty ?? null })), {
        periodLabel: periodText,
        unitFilter,
        foodQty: counts.foodQty,
        softQty: counts.softQty,
        totalRevenue: counts.totalRevenue,
        totalQty: counts.totalQty,
        paidOrders: filteredOrders.length,
      });
      toast.success("PDF downloaded");
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't make the PDF. Please try again."));
    }
  };

  const getItemDepartment = useMemo(
    () => makeGetItemDepartment(menuItems),
    [menuItems],
  );

  // Menu item id by name, for order lines that carry no menu_item_id.
  const menuIdByName = useMemo(() => {
    const m = new Map<string, string>();
    for (const it of menuItems) {
      const k = nameKey(it?.name);
      if (k && it?.id != null && !m.has(k)) m.set(k, String(it.id));
    }
    return m;
  }, [menuItems]);

  const leftFor = useMemo(() => {
    const byMenuId = new Map<string, { makeable: number; status: string }>();
    for (const a of availability) {
      if (a?.menu_item_id != null) byMenuId.set(String(a.menu_item_id), a);
    }
    // Store item with the same name: total in all places.
    const byName = new Map<string, { qty: number; min: number }>();
    for (const s of storeItems) {
      const k = nameKey(s?.name);
      if (!k || byName.has(k)) continue;
      const qty = (s?.stock_by_location ?? []).reduce(
        (sum: number, x: any) => sum + (Number(x?.quantity) || 0),
        0,
      );
      byName.set(k, { qty, min: Number(s?.min_quantity) || 0 });
    }
    return (row: AggregatedItemRow): LeftInStore => {
      const a = row.menuId ? byMenuId.get(row.menuId) : undefined;
      if (a) {
        const qty = Math.max(0, Number(a.makeable) || 0);
        return { qty, low: a.status !== "in_stock" };
      }
      const s = byName.get(nameKey(row.item));
      if (s) return { qty: s.qty, low: s.qty <= 0 || (s.min > 0 && s.qty <= s.min) };
      return null;
    };
  }, [availability, storeItems]);

  const filteredOrders = useMemo(() => {
    const paid = payments.filter((p) => normalizeStatus(p?.status) === "paid");
    const paidOrderIdSet = new Set(
      paid.map((p) => normalizeId(p?.order_id)).filter(Boolean),
    );
    const isPaidOrder = makeIsPaidOrder(paidOrderIdSet);
    const paidOrders = orders.filter(isPaidOrder);

    const from = dateRange.from ? startOfLocalDay(new Date(`${dateRange.from}T00:00:00`)) : null;
    const to = dateRange.to ? endOfLocalDay(new Date(`${dateRange.to}T00:00:00`)) : null;

    const within = (o: any) => {
      if (!from && !to) return true;
      const dt = toDate(o?.created_at || o?.updated_at);
      if (!dt) return false;
      if (from && dt < from) return false;
      if (to && dt > to) return false;
      return true;
    };

    return paidOrders.filter(within);
  }, [orders, payments, dateRange]);

  const itemsRows = useMemo<AggregatedItemRow[]>(() => {
    const map = new Map<string, AggregatedItemRow>();
    for (const o of filteredOrders) {
      const orderFallback = String(o?.type || "").trim().toLowerCase();
      const fallbackDept = orderFallback === "bakery" ? "cafe" : orderFallback;
      const items = Array.isArray(o?.items) ? o.items : [];
      for (const it of items) {
        const unit = getItemDepartment(it) || fallbackDept || "uncategorized";
        if (unitFilter !== "all" && unit !== unitFilter) continue;
        const name = String(it?.menu_item_name || it?.name || "").trim();
        if (!name) continue;
        const qty = parseInt(it?.quantity, 10) || 0;
        const revenue = getItemSubtotal(it);
        const key = `${unit}__${name}`;
        const menuId =
          it?.menu_item_id != null && it.menu_item_id !== ""
            ? String(it.menu_item_id)
            : menuIdByName.get(nameKey(name)) ?? null;
        const prev =
          map.get(key) || { unit, item: name, qtySold: 0, revenue: 0, menuId };
        if (!prev.menuId && menuId) prev.menuId = menuId;
        prev.qtySold += qty;
        prev.revenue += Number.isFinite(revenue) ? revenue : 0;
        map.set(key, prev);
      }
    }
    return Array.from(map.values())
      .map((r) => ({
        ...r,
        revenue: Math.round((r.revenue + Number.EPSILON) * 100) / 100,
      }))
      .sort((a, b) =>
        sortBy === "qty"
          ? b.qtySold - a.qtySold || b.revenue - a.revenue
          : b.revenue - a.revenue || b.qtySold - a.qtySold,
      );
  }, [filteredOrders, getItemDepartment, menuIdByName, unitFilter, sortBy]);

  const counts = useMemo(() => {
    let foodQty = 0;
    let softQty = 0;
    let totalRevenue = 0;
    let totalQty = 0;
    for (const r of itemsRows) {
      totalQty += r.qtySold || 0;
      if (isBeverageUnit(r.unit)) softQty += r.qtySold || 0;
      else foodQty += r.qtySold || 0;
      totalRevenue += r.revenue || 0;
    }
    return {
      foodQty,
      softQty,
      totalQty,
      totalRevenue: Math.round((totalRevenue + Number.EPSILON) * 100) / 100,
    };
  }, [itemsRows]);

  // Unit-filter pills are driven by the branch's actual menu main categories
  // rather than a fixed cafe/restaurant/barista list, which varies per tenant.
  const unitFilters = useMemo(() => {
    const set = new Set<string>();
    for (const it of menuItems) {
      const mc = String(it?.main_category || "").trim().toLowerCase();
      if (mc) set.add(mc);
    }
    return ["all", ...Array.from(set).sort()];
  }, [menuItems]);

  const periodText =
    viewingLabel === "Today" ? `Today, ${niceDay(todayIso())}` : viewingLabel;
  const sectionText = unitFilter === "all" ? "All sections" : humanize(unitFilter);

  const shownRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return itemsRows;
    return itemsRows.filter((r) => r.item.toLowerCase().includes(q));
  }, [itemsRows, search]);

  const shownTotals = useMemo(() => {
    let qty = 0;
    let money = 0;
    for (const r of shownRows) {
      qty += r.qtySold || 0;
      money += r.revenue || 0;
    }
    return { qty, money: Math.round((money + Number.EPSILON) * 100) / 100 };
  }, [shownRows]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Food & drinks sold"
        description="How many of each item was sold, and how much money it brought in."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleExportPdf}>
              <Download />
              Download PDF
            </Button>
            <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing}>
              <RefreshCw className={`mr-2 size-4 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        }
      />

      {loading ? (
        <div className="space-y-6">
          <Skeleton className="h-24 w-full rounded-card" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <Skeleton className="h-96 w-full rounded-card" />
        </div>
      ) : (
        <>
          {/* Filters */}
          <Card>
            <CardContent className="space-y-4 pt-6">
              <DateFilterBar
                onChange={(range, meta) => {
                  setDateRange(range);
                  setViewingLabel(meta.label);
                }}
              />

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-muted-foreground mr-1 text-xs font-semibold">Section:</span>
                {unitFilters.map((unit) => (
                  <Badge
                    key={unit}
                    onClick={() => setUnitFilter(unit)}
                    variant={unitFilter === unit ? "default" : "secondary"}
                    className="cursor-pointer px-2.5 py-1">
                    {humanize(unit)}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* What you are looking at */}
          <p className="text-muted-foreground text-sm">
            Showing <span className="text-foreground font-semibold">{periodText}</span>
            {" · "}
            <span className="text-foreground font-semibold">{sectionText}</span>
            {" · "}
            <span className="text-foreground font-semibold">
              {filteredOrders.length.toLocaleString()}
            </span>{" "}
            paid {filteredOrders.length === 1 ? "order" : "orders"}
          </p>

          {/* Stats */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label="Food sold"
              value={counts.foodQty.toLocaleString()}
              hint="Food items, all added up"
              icon={<Coffee className="text-success size-6" />}
            />
            <StatCard
              label="Drinks sold"
              value={counts.softQty.toLocaleString()}
              hint="Drinks, all added up"
              icon={<TrendingUp className="text-primary size-6" />}
            />
            <StatCard
              label="Money taken in"
              value={formatETB(counts.totalRevenue)}
              hint="From all items below"
              icon={<Coins className="text-warning size-6" />}
            />
            <StatCard
              label="Paid orders"
              value={filteredOrders.length.toLocaleString()}
              hint="Unpaid orders are not counted"
              icon={<ReceiptTextIcon className="text-muted-foreground size-6" />}
            />
          </div>

          {/* Items table */}
          <Card>
            <CardHeader className="flex flex-col gap-3 border-b pb-3 md:flex-row md:items-end md:justify-between">
              <div>
                <CardTitle>Each item</CardTitle>
                <CardDescription>
                  {itemsRows.length.toLocaleString()} different{" "}
                  {itemsRows.length === 1 ? "item" : "items"} sold.{" "}
                  {sortBy === "qty" ? "Most sold first." : "Most money first."}
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Find an item…"
                  className="h-9 w-44"
                />
                <div className="flex gap-1.5">
                  <Badge
                    onClick={() => setSortBy("qty")}
                    variant={sortBy === "qty" ? "default" : "secondary"}
                    className="cursor-pointer px-2.5 py-1">
                    Most sold
                  </Badge>
                  <Badge
                    onClick={() => setSortBy("money")}
                    variant={sortBy === "money" ? "default" : "secondary"}
                    className="cursor-pointer px-2.5 py-1">
                    Most money
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 text-right">#</TableHead>
                    <TableHead>Item</TableHead>
                    <TableHead>Section</TableHead>
                    <TableHead className="text-right">Price each</TableHead>
                    <TableHead className="text-right">Number sold</TableHead>
                    <TableHead className="text-right">Money taken in</TableHead>
                    <TableHead className="text-right">Share of money</TableHead>
                    <TableHead className="text-right">Left in store</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shownRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-muted-foreground py-12 text-center text-sm">
                        {itemsRows.length === 0
                          ? "Nothing was sold for these dates and section. Try other dates."
                          : "No item matches that name."}
                      </TableCell>
                    </TableRow>
                  ) : (
                    <>
                      {shownRows.map((r, idx) => {
                        const priceEach = r.qtySold > 0 ? r.revenue / r.qtySold : 0;
                        const share =
                          counts.totalRevenue > 0 ? (r.revenue / counts.totalRevenue) * 100 : 0;
                        const left = leftFor(r);
                        return (
                          <TableRow key={`${r.unit}-${r.item}`}>
                            <TableCell className="text-muted-foreground text-right text-sm tabular-nums">
                              {idx + 1}
                            </TableCell>
                            <TableCell className="text-foreground text-sm font-semibold">
                              {r.item}
                            </TableCell>
                            <TableCell className="text-muted-foreground text-sm">
                              {humanize(r.unit)}
                            </TableCell>
                            <TableCell className="text-muted-foreground text-right text-sm tabular-nums">
                              {r.qtySold > 0 ? formatETB(priceEach) : "—"}
                            </TableCell>
                            <TableCell className="text-right text-base font-semibold tabular-nums">
                              {r.qtySold.toLocaleString()}
                            </TableCell>
                            <TableCell className="text-success text-right font-semibold tabular-nums">
                              {formatETB(r.revenue)}
                            </TableCell>
                            <TableCell className="text-muted-foreground text-right text-sm tabular-nums">
                              {share.toFixed(1)}%
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {left === null ? (
                                <span className="text-muted-foreground text-sm" title="Not linked to the store">
                                  —
                                </span>
                              ) : (
                                <span
                                  className={
                                    left.qty <= 0
                                      ? "text-destructive font-semibold"
                                      : left.low
                                        ? "text-warning font-semibold"
                                        : "text-foreground font-semibold"
                                  }>
                                  {left.qty <= 0 ? "None left" : left.qty.toLocaleString()}
                                </span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableCell />
                        <TableCell className="font-semibold" colSpan={3}>
                          Total{search.trim() ? " (items shown)" : ""}
                        </TableCell>
                        <TableCell className="text-right text-base font-bold tabular-nums">
                          {shownTotals.qty.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-success text-right font-bold tabular-nums">
                          {formatETB(shownTotals.money)}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-right text-sm tabular-nums">
                          {counts.totalRevenue > 0
                            ? `${((shownTotals.money / counts.totalRevenue) * 100).toFixed(1)}%`
                            : "—"}
                        </TableCell>
                        <TableCell />
                      </TableRow>
                    </>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <p className="text-muted-foreground text-xs">
            Price each = money taken in ÷ number sold. Only paid orders are counted. Orders
            charged to an organisation account are not counted here. Left in store = how many
            you can still sell from the store right now (from the item&apos;s recipe, or the store
            item with the same name). — means the item is not linked to the store.
          </p>
        </>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="flex items-center justify-between pt-6">
        <div>
          <p className="text-muted-foreground text-xs font-semibold">{label}</p>
          <p className="text-2xl font-semibold tabular-nums">{value}</p>
          <p className="text-muted-foreground text-xs">{hint}</p>
        </div>
        {icon}
      </CardContent>
    </Card>
  );
}

const niceDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
