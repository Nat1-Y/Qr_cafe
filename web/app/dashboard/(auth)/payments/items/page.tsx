"use client";

import { t, tn, tr } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { Coffee, Coins, Download, PackageIcon, RefreshCw, TrendingUp } from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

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
import { PageHeader } from "@/components/page-header";
import { DATE_PRESETS, DateFilterBar, todayIso, type DateFilterPreset, type DateRange } from "@/components/date-filter-bar";
import { ItemsSoldPrint } from "@/components/payments/items-sold-print";
import { Orders, Payments, Menu, Inventory, Recipes, type CameInRow } from "@/lib/resources";
import { formatETB, humanize } from "@/lib/format";
import {
  exportItemsSoldPdf,
  getItemSubtotal,
  isVoidedOrderStatus,
  makeGetItemDepartment,
  makeIsPaidOrder,
  normalizeId,
  normalizeStatus,
} from "@/lib/reports";
import { friendlyError } from "@/lib/errors";
import { makeStoreMatcher } from "@/lib/store-match";
import { isAllAccessRole } from "@/lib/permissions";
import { itemsSold } from "@/lib/shared/items-sold";
import { sectionFinder, sectionKey } from "@/lib/shared/sections";
import type { SoldReport } from "@/lib/shared/paper";
import { useIsClient } from "@/hooks/use-is-client";
import { getUser } from "@/lib/auth";

type AggregatedItemRow = {
  unit: string;
  item: string;
  menuId: string | null;
  qtySold: number;
  revenue: number;
  paidQty: number;
  paidMoney: number;
  unpaidQty: number;
  unpaidMoney: number;
};

/**
 * What is left in the store for one item sold. When there is no number,
 * `note` says why in plain words (no recipe, empty recipe, recipe off).
 * `takenOnSale`: true when each sale already took this item out of the store
 * (it has a recipe), false for a store item matched only by its name (a sale
 * does not touch it). `min` is the store's own low stock alert, 0 = none.
 */
type LeftInStore =
  | { qty: number; low: boolean; from: string; takenOnSale: boolean; min: number; came: Came }
  | { qty: null; note: string };

/** How many came into the store: inside the chosen days, and after them up to now. */
type Came = { in: number; after: number };
const noCame: Came = { in: 0, after: 0 };

/**
 * The store before and after the chosen days:
 * was (before) + came in − sold = left (after).
 */
type StoreCount =
  | { was: number; cameIn: number; left: number; low: boolean; from: string }
  | { was: null; cameIn: null; left: null; note: string };

/**
 * How many can be made from a recipe with the stock `have` gives.
 * Infinity when the recipe takes nothing from the store.
 */
function makeableFrom(recipe: any, have: (itemId: string) => number) {
  const servings = Math.max(1, Number(recipe?.yield_quantity) || 1);
  let makeable = Infinity;
  for (const ing of recipe?.ingredients ?? []) {
    const per = ((Number(ing?.quantity) || 0) * (Number(ing?.waste_factor) || 1)) / servings;
    if (per <= 0) continue;
    makeable = Math.min(makeable, Math.floor(have(String(ing?.inventory_item_id)) / per));
  }
  return makeable;
}

/**
 * Store items that came in, turned into servings of a recipe: how many more
 * could be made because of them.
 */
function cameAsServings(recipe: any, stock: (id: string) => number, came: (id: string) => Came): Came {
  const without = (takeAfter: boolean, takeIn: boolean) =>
    makeableFrom(recipe, (id) => {
      const c = came(id);
      return stock(id) - (takeAfter ? c.after : 0) - (takeIn ? c.in : 0);
    });
  const now = without(false, false);
  if (!Number.isFinite(now)) return noCame;
  const beforeAfter = without(true, false);
  const beforeAll = without(true, true);
  return { in: Math.max(0, beforeAfter - beforeAll), after: Math.max(0, now - beforeAfter) };
}

/** At or under this many left counts as running low (same as the server). */
const LOW_LEFT = 5;

/** One number split into paid and unpaid. */
type Split = { all: number; paid: number; unpaid: number };
const emptySplit = (): Split => ({ all: 0, paid: 0, unpaid: 0 });

const nameKey = (s: unknown) => String(s ?? "").trim().toLowerCase();
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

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
  // Recipes with their store items, to work out "left in store" here when the
  // server's list has no number for an item.
  const [recipes, setRecipes] = useState<any[]>([]);
  // Set when the store numbers could not be read, so the page can say why
  // "Left in store" is empty instead of quietly showing nothing.
  const [storeError, setStoreError] = useState<string | null>(null);
  // What came into the stores in the chosen days (item requests, transfers, bought).
  const [cameRows, setCameRows] = useState<CameInRow[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  const [dateRange, setDateRange] = useState<DateRange>(() => ({ from: todayIso(), to: todayIso() }));
  const [viewingLabel, setViewingLabel] = useState("Today");
  const [datePreset, setDatePreset] = useState<DateFilterPreset>("today");
  const isClient = useIsClient();
  const isOwner = isClient && isAllAccessRole(getUser()?.role);
  const [unitFilter, setUnitFilter] = useState<string>("all");
  // One menu item (its name, lower case) inside the chosen section, or "all".
  const [menuFilter, setMenuFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"qty" | "money">("qty");
  const [search, setSearch] = useState("");

  const fetchData = async () => {
    let storeErr: string | null = null;
    const noteStoreError = (e: unknown) => {
      storeErr ??= friendlyError(e, "Couldn't read the store.");
      return [];
    };
    const [ord, pay, menu, avail, store, rec] = await Promise.all([
      // Organization orders settle on their own credit ledger, not as cash
      // sales — never count them toward this items-sold report.
      Orders.list({ exclude_organization: "1" }).catch(() => []),
      Payments.history().catch(() => []),
      Menu.items().catch(() => []),
      // People who may not read the store get no "Left in store" numbers,
      // and the page tells them why.
      Inventory.menuAvailability().catch(noteStoreError),
      Inventory.list().catch(noteStoreError),
      Recipes.list().catch(noteStoreError),
    ]);
    setStoreError(storeErr);
    setRecipes(Array.isArray(rec) ? rec : []);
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

  // What came into the stores: read again when the days change.
  useEffect(() => {
    let current = true;
    Inventory.cameIn({ date_from: dateRange.from, date_to: dateRange.to })
      .then((rows) => current && setCameRows(Array.isArray(rows) ? rows : []))
      .catch(() => current && setCameRows([]));
    return () => {
      current = false;
    };
  }, [dateRange.from, dateRange.to, reloadKey]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setReloadKey((n) => n + 1);
    try {
      await fetchData();
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't refresh. Please try again."));
    } finally {
      setRefreshing(false);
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

  // Every menu item with a given name. The same item can be on the menu more
  // than once (e.g. one drink in Bar1, Bar2 and Bar3), and the recipe may be on
  // only one of them.
  const menuByName = useMemo(() => {
    const m = new Map<string, { id: string; section: string }[]>();
    for (const it of menuItems) {
      const k = nameKey(it?.name);
      if (!k || it?.id == null) continue;
      const list = m.get(k) ?? [];
      list.push({ id: String(it.id), section: nameKey(it?.main_category) });
      m.set(k, list);
    }
    return m;
  }, [menuItems]);

  const leftFor = useMemo(() => {
    // 1. The server's number (stock at the place the recipe takes from).
    const serverLeft = new Map<string, { makeable: number; status: string; location_id?: string }>();
    for (const a of availability) {
      if (a?.menu_item_id != null) serverLeft.set(String(a.menu_item_id), a);
    }

    // Store stock per store item: all places added up.
    type StoreHit = { id: string; name: string; qty: number; min: number };
    const stockById = new Map<string, number>();
    // Stock of one item in one store: "itemId_storeId".
    const stockAt = new Map<string, number>();
    const hits: StoreHit[] = [];
    for (const s of storeItems) {
      if (s?.id == null) continue;
      for (const x of s?.stock_by_location ?? []) {
        stockAt.set(`${s.id}_${x?.location_id}`, Number(x?.quantity) || 0);
      }
      const qty = (s?.stock_by_location ?? []).reduce(
        (sum: number, x: any) => sum + (Number(x?.quantity) || 0),
        0,
      );
      stockById.set(String(s.id), qty);
      hits.push({ id: String(s.id), name: String(s?.name ?? ""), qty, min: Number(s?.min_quantity) || 0 });
    }
    // The store item for a menu item, by name (see lib/store-match.ts).
    const storeItemFor = makeStoreMatcher(hits);
    // What came in. Into one store: item requests, transfers and bought items.
    // For all stores added up, only bought items count (a transfer only moves
    // items from one store to another).
    const cameAt = new Map<string, Came>();
    const bought = new Map<string, Came>();
    const addCame = (m: Map<string, Came>, k: string, r: CameInRow) => {
      const c = m.get(k) ?? { in: 0, after: 0 };
      m.set(k, { in: c.in + (Number(r.came_in) || 0), after: c.after + (Number(r.came_in_after) || 0) });
    };
    for (const r of cameRows) {
      addCame(cameAt, `${r.inventory_item_id}_${r.location_id}`, r);
      if (r.movement_type === "purchase") addCame(bought, String(r.inventory_item_id), r);
    }
    const boughtOf = (id: string) => bought.get(id) ?? noCame;

    const fromStoreItem = (h: StoreHit): LeftInStore => ({
      qty: Math.max(0, h.qty),
      low: h.qty <= 0 || (h.min > 0 ? h.qty <= h.min : h.qty <= LOW_LEFT),
      from: t("Store item: {name}", { name: h.name }),
      takenOnSale: false,
      min: h.min,
      came: boughtOf(h.id),
    });

    // 2. Worked out here from the recipe and the store stock, for items the
    // server gave no number for.
    const recipeByMenuId = new Map<string, any>();
    for (const r of recipes) {
      if (r?.menu_item_id != null) recipeByMenuId.set(String(r.menu_item_id), r);
    }
    const allStock = (id: string) => stockById.get(id) ?? 0;
    const fromRecipe = (recipe: any): LeftInStore => {
      if (recipe?.is_active === false) return { qty: null, note: "Recipe is off" };
      const makeable = makeableFrom(recipe, allStock);
      if (!Number.isFinite(makeable)) return { qty: null, note: "Recipe has no store items" };
      const qty = Math.max(0, makeable);
      return {
        qty,
        low: qty <= LOW_LEFT,
        from: "From the recipe",
        takenOnSale: true,
        min: 0,
        came: cameAsServings(recipe, allStock, boughtOf),
      };
    };

    const forMenuId = (id: string | null | undefined): LeftInStore | undefined => {
      if (!id) return undefined;
      const a = serverLeft.get(id);
      const recipe = recipeByMenuId.get(id);
      if (a) {
        const qty = Math.max(0, Number(a.makeable) || 0);
        // The store the recipe takes from: everything that came into it counts.
        const loc = a.location_id;
        const came =
          recipe && loc
            ? cameAsServings(
                recipe,
                (item) => stockAt.get(`${item}_${loc}`) ?? 0,
                (item) => cameAt.get(`${item}_${loc}`) ?? noCame,
              )
            : noCame;
        return { qty, low: a.status !== "in_stock", from: "From the recipe", takenOnSale: true, min: 0, came };
      }
      return recipe ? fromRecipe(recipe) : undefined;
    };

    return (row: AggregatedItemRow): LeftInStore => {
      // The item sold itself.
      const own = forMenuId(row.menuId);
      if (own && own.qty !== null) return own;

      // The same item listed again (e.g. one drink in Bar1, Bar2 and Bar3)
      // with the recipe on another copy — same section first.
      const copies = (menuByName.get(nameKey(row.item)) ?? []).filter((m) => m.id !== row.menuId);
      copies.sort((a, b) => Number(b.section === row.unit) - Number(a.section === row.unit));
      for (const c of copies) {
        const left = forMenuId(c.id);
        if (left && left.qty !== null) return left;
      }

      // A store item with the same name.
      const s = storeItemFor(row.item);
      if (s) return fromStoreItem(s);

      return own ?? { qty: null, note: "No recipe or store item" };
    };
  }, [availability, storeItems, recipes, menuByName, cameRows]);

  // All orders in the chosen dates (cancelled ones left out), each marked
  // paid or unpaid.
  const ordersInRange = useMemo(() => {
    const paid = payments.filter((p) => normalizeStatus(p?.status) === "paid");
    const paidOrderIdSet = new Set(
      paid.map((p) => normalizeId(p?.order_id)).filter(Boolean),
    );
    const isPaidOrder = makeIsPaidOrder(paidOrderIdSet);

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

    return orders
      .filter((o) => !isVoidedOrderStatus(o?.status) && within(o))
      .map((o) => ({ order: o, paid: isPaidOrder(o) }));
  }, [orders, payments, dateRange]);

  // The section and name an order line is counted under.
  const lineKey = useMemo(
    () => (o: any, it: any) => {
      const orderFallback = String(o?.type || "").trim().toLowerCase();
      const fallbackDept = orderFallback === "bakery" ? "cafe" : orderFallback;
      const unit = getItemDepartment(it) || fallbackDept || "uncategorized";
      const name = String(it?.menu_item_name || it?.name || "").trim();
      return { unit, name, key: `${unit}__${name}` };
    },
    [getItemDepartment],
  );

  // How many of each item sold AFTER the chosen days (up to now). The store
  // number is today's, so for days in the past these sales are added back to
  // find what was left at the end of those days.
  const soldAfter = useMemo(() => {
    const m = new Map<string, number>();
    if (!dateRange.to || dateRange.to >= todayIso()) return m;
    const to = endOfLocalDay(new Date(`${dateRange.to}T00:00:00`));
    for (const o of orders) {
      if (isVoidedOrderStatus(o?.status)) continue;
      const dt = toDate(o?.created_at || o?.updated_at);
      if (!dt || dt <= to) continue;
      for (const it of Array.isArray(o?.items) ? o.items : []) {
        const { name, key } = lineKey(o, it);
        if (!name) continue;
        m.set(key, (m.get(key) ?? 0) + (parseInt(it?.quantity, 10) || 0));
      }
    }
    return m;
  }, [orders, dateRange, lineKey]);

  // Store before and after for one item: was − sold = left.
  const storeFor = useMemo(
    () =>
      (row: AggregatedItemRow): StoreCount => {
        const s = leftFor(row);
        if (s.qty === null) return { was: null, cameIn: null, left: null, note: s.note };
        const cameIn = s.came.in;
        let was: number;
        let left: number;
        if (s.takenOnSale) {
          // Each sale already took it out: today's number is after the sales.
          // Take away what came in after these days, add back what sold after.
          left = Math.max(0, s.qty + (soldAfter.get(`${row.unit}__${row.item}`) ?? 0) - s.came.after);
          was = Math.max(0, left + row.qtySold - cameIn);
        } else {
          // Sales don't touch this store item: today's number is before them.
          was = Math.max(0, s.qty - s.came.after - cameIn);
          left = Math.max(0, was + cameIn - row.qtySold);
        }
        const low = left <= 0 || left <= (s.min > 0 ? s.min : LOW_LEFT);
        return { was, cameIn, left, low, from: s.from };
      },
    [leftFor, soldAfter],
  );

  const orderCounts = useMemo(() => {
    const paid = ordersInRange.filter((x) => x.paid).length;
    return { all: ordersInRange.length, paid, unpaid: ordersInRange.length - paid };
  }, [ordersInRange]);

  const itemsRows = useMemo<AggregatedItemRow[]>(() => {
    const map = new Map<string, AggregatedItemRow>();
    for (const { order: o, paid } of ordersInRange) {
      const items = Array.isArray(o?.items) ? o.items : [];
      for (const it of items) {
        const { unit, name, key } = lineKey(o, it);
        if (unitFilter !== "all" && unit !== unitFilter) continue;
        if (!name) continue;
        if (menuFilter !== "all" && nameKey(name) !== menuFilter) continue;
        const qty = parseInt(it?.quantity, 10) || 0;
        const sub = getItemSubtotal(it);
        const money = Number.isFinite(sub) ? sub : 0;
        const menuId =
          it?.menu_item_id != null && it.menu_item_id !== ""
            ? String(it.menu_item_id)
            : menuIdByName.get(nameKey(name)) ?? null;
        const prev =
          map.get(key) || {
            unit,
            item: name,
            menuId,
            qtySold: 0,
            revenue: 0,
            paidQty: 0,
            paidMoney: 0,
            unpaidQty: 0,
            unpaidMoney: 0,
          };
        if (!prev.menuId && menuId) prev.menuId = menuId;
        prev.qtySold += qty;
        prev.revenue += money;
        if (paid) {
          prev.paidQty += qty;
          prev.paidMoney += money;
        } else {
          prev.unpaidQty += qty;
          prev.unpaidMoney += money;
        }
        map.set(key, prev);
      }
    }
    // One item chosen but not sold in these days: still show its card
    // (was in store, came in, left).
    if (menuFilter !== "all" && map.size === 0) {
      const picked = menuItems.find(
        (it) => nameKey(it?.name) === menuFilter && (unitFilter === "all" || nameKey(it?.main_category) === unitFilter),
      );
      if (picked) {
        const unit = nameKey(picked.main_category) || "uncategorized";
        map.set("picked", {
          unit,
          item: String(picked.name).trim(),
          menuId: String(picked.id),
          qtySold: 0,
          revenue: 0,
          paidQty: 0,
          paidMoney: 0,
          unpaidQty: 0,
          unpaidMoney: 0,
        });
      }
    }
    return Array.from(map.values())
      .map((r) => ({
        ...r,
        revenue: round2(r.revenue),
        paidMoney: round2(r.paidMoney),
        unpaidMoney: round2(r.unpaidMoney),
      }))
      .sort((a, b) =>
        sortBy === "qty"
          ? b.qtySold - a.qtySold || b.revenue - a.revenue
          : b.revenue - a.revenue || b.qtySold - a.qtySold,
      );
  }, [ordersInRange, lineKey, menuIdByName, unitFilter, menuFilter, menuItems, sortBy]);

  const counts = useMemo(() => {
    const total = emptySplit();
    const food = emptySplit();
    const drinks = emptySplit();
    const money = emptySplit();
    for (const r of itemsRows) {
      const bucket = isBeverageUnit(r.unit) ? drinks : food;
      for (const s of [total, bucket]) {
        s.all += r.qtySold;
        s.paid += r.paidQty;
        s.unpaid += r.unpaidQty;
      }
      money.all += r.revenue;
      money.paid += r.paidMoney;
      money.unpaid += r.unpaidMoney;
    }
    money.all = round2(money.all);
    money.paid = round2(money.paid);
    money.unpaid = round2(money.unpaid);
    return { total, food, drinks, money };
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

  // The menu items of the chosen section, to pick one.
  const sectionItems = useMemo(() => {
    if (unitFilter === "all") return [];
    const seen = new Map<string, string>();
    for (const it of menuItems) {
      if (nameKey(it?.main_category) !== unitFilter) continue;
      const k = nameKey(it?.name);
      if (k && !seen.has(k)) seen.set(k, String(it.name).trim());
    }
    return Array.from(seen, ([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [menuItems, unitFilter]);

  const pickSection = (unit: string) => {
    setUnitFilter(unit);
    setMenuFilter("all");
  };

  const periodText =
    viewingLabel === "Today" ? `Today, ${niceDay(todayIso())}` : viewingLabel;
  const sectionText =
    (unitFilter === "all" ? t("All sections") : humanize(unitFilter)) +
    (menuFilter !== "all" ? ` · ${sectionItems.find((i) => i.key === menuFilter)?.name ?? ""}` : "");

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
    return { qty, money: round2(money) };
  }, [shownRows]);

  // The owner's paper: the days, section, item and search on this page, added
  // up like the cashier's Items sold paper (only what is paid). When none of it
  // is paid yet, the paper lists what is not paid and says so.
  const { report: soldReport, unpaid: soldUnpaid } = useMemo<{ report: SoldReport; unpaid: boolean }>(() => {
    const names = new Map<string, string>();
    const sectionById = new Map<string, string>();
    for (const it of menuItems) {
      const key = sectionKey(it?.main_category);
      if (!key) continue;
      if (!names.has(key)) names.set(key, humanize(String(it.main_category)));
      if (it?.id != null) sectionById.set(String(it.id), key);
    }
    const q = search.trim().toLowerCase();
    const from = dateRange.from ?? todayIso();
    const to = dateRange.to ?? from;
    const find = sectionFinder(sectionById);
    const add = (withUnpaid: boolean) =>
      itemsSold(orders, payments, find, { from, to }, unitFilter === "all" ? "all" : sectionKey(unitFilter), {
        only: (name) => (menuFilter === "all" || nameKey(name) === menuFilter) && name.toLowerCase().includes(q),
        // This page lists items under their section on the menu now. An older
        // order can still carry the section the item had before.
        showIn: (it) => sectionById.get(String(it?.menu_item_id ?? "")) ?? find(it),
        withUnpaid,
      });
    const paid = add(false);
    const sold = paid.sections.length > 0 ? paid : add(true);
    const unpaid = paid.sections.length === 0 && sold.sections.length > 0;
    const days = from === to ? slashDay(from) : `${slashDay(from)} – ${slashDay(to)}`;
    const choice = DATE_PRESETS.find((p) => p.value === datePreset)?.label ?? "";
    const report: SoldReport = {
      ...sold,
      period: datePreset === "custom" || datePreset === "range" ? days : `${tr(choice)} · ${days}`,
      filter: sectionText + (q ? ` · "${search.trim()}"` : "") + (unpaid ? ` · ${t("Not paid yet")}` : ""),
      sections: sold.sections.map((s) => ({
        section: names.get(s.section) ?? (s.section === "other" ? t("Other") : humanize(s.section)),
        rows: s.rows.map((r) => ({ item: r.item, qty: r.qty, money: r.money })),
        qty: s.qty,
        money: s.money,
      })),
    };
    return { report, unpaid };
  }, [orders, payments, menuItems, dateRange, datePreset, unitFilter, menuFilter, search, sectionText]);

  const handleExportPdf = () => {
    try {
      exportItemsSoldPdf(itemsRows.map((r) => ({ ...r, ...storeFor(r) })), {
        periodLabel: periodText,
        unitFilter,
        foodQty: counts.food.all,
        softQty: counts.drinks.all,
        totalRevenue: counts.money.all,
        totalQty: counts.total.all,
        paidOrders: orderCounts.paid,
        unpaidOrders: orderCounts.unpaid,
        paidMoney: counts.money.paid,
        unpaidMoney: counts.money.unpaid,
      });
      toast.success("PDF downloaded");
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't make the PDF. Please try again."));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Food & drinks sold"
        description="For each item: what was in the store, what came in, how many sold, and what is left."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {isOwner && <ItemsSoldPrint report={soldReport} unpaid={soldUnpaid} disabled={loading || refreshing} />}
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
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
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
                  setDatePreset(meta.preset);
                }}
              />

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-foreground mr-1 text-base font-bold">Section:</span>
                {unitFilters.map((unit) => (
                  <Badge
                    key={unit}
                    onClick={() => pickSection(unit)}
                    variant={unitFilter === unit ? "default" : "secondary"}
                    className="cursor-pointer px-4 py-2 text-sm font-bold">
                    {unit === "all" ? t("All") : humanize(unit)}
                  </Badge>
                ))}
              </div>

              {sectionItems.length > 0 && (
                <div className="bg-muted/40 space-y-2 rounded-2xl p-3">
                  <p className="text-foreground text-base font-bold">{t("Menu item:")}</p>
                  <div className="flex max-h-64 flex-wrap gap-2 overflow-y-auto">
                    <Badge
                      onClick={() => setMenuFilter("all")}
                      variant={menuFilter === "all" ? "default" : "secondary"}
                      className="cursor-pointer px-4 py-2 text-sm font-bold">
                      {t("All items")}
                    </Badge>
                    {sectionItems.map((it) => (
                      <Badge
                        key={it.key}
                        onClick={() => setMenuFilter(it.key)}
                        variant={menuFilter === it.key ? "default" : "secondary"}
                        className="cursor-pointer px-4 py-2 text-sm font-bold">
                        <span data-no-translate>{it.name}</span>
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {storeError && (
            <p className="bg-warning-soft text-warning rounded-2xl px-4 py-3 text-sm font-semibold">{t("Left in store can't be shown right now: {storeError}", { storeError })}</p>
          )}

          {/* Totals, split into paid and unpaid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SplitStatCard
              label="All items"
              split={counts.total}
              show={(n) => n.toLocaleString()}
              icon={<PackageIcon className="text-foreground size-5" />}
            />
            <SplitStatCard
              label="Food"
              split={counts.food}
              show={(n) => n.toLocaleString()}
              icon={<Coffee className="text-success size-5" />}
            />
            <SplitStatCard
              label="Drinks"
              split={counts.drinks}
              show={(n) => n.toLocaleString()}
              icon={<TrendingUp className="text-primary size-5" />}
            />
            <SplitStatCard
              label="Value of items"
              split={counts.money}
              show={formatETB}
              icon={<Coins className="text-warning size-5" />}
            />
          </div>

          {/* Each item */}
          <Card>
            <CardHeader className="flex flex-col gap-3 pb-3 md:flex-row md:items-end md:justify-between">
              <div className="space-y-2">
                <CardTitle>Each item</CardTitle>
                <CardDescription>
                  {periodText} · {sectionText} · {tn(itemsRows.length, "{n} different item.", "{n} different items.")}{" "}
                  {sortBy === "qty" ? "Most sold first." : "Most money first."}
                </CardDescription>
                <div className="flex flex-wrap gap-1.5">
                  <CountPill label="Orders" value={orderCounts.all} />
                  <CountPill label="Paid" value={orderCounts.paid} tone="success" />
                  <CountPill label="Unpaid" value={orderCounts.unpaid} tone={orderCounts.unpaid > 0 ? "danger" : undefined} />
                </div>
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
            <CardContent className="pt-3">
              {shownRows.length === 0 ? (
                <p className="text-muted-foreground py-12 text-center text-sm">
                  {itemsRows.length === 0
                    ? "Nothing was ordered for these dates and section. Try other dates."
                    : "No item matches that name."}
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {shownRows.map((r, idx) => (
                      <ItemCard
                        key={`${r.unit}-${r.item}`}
                        rank={idx + 1}
                        row={r}
                        store={storeFor(r)}
                      />
                    ))}
                  </div>

                  {/* Total */}
                  <div className="bg-primary/5 mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4">
                    <p className="font-semibold">
                      {search.trim() ? t("Total (items shown)") : t("Total")}
                    </p>
                    <div className="flex flex-wrap items-center gap-6">
                      <div className="text-right">
                        <p className="text-muted-foreground text-xs font-semibold">Number sold</p>
                        <p className="text-xl font-bold tabular-nums">
                          {shownTotals.qty.toLocaleString()}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-muted-foreground text-xs font-semibold">Value</p>
                        <p className="text-xl font-bold tabular-nums">
                          {formatETB(shownTotals.money)}
                        </p>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
          <p className="text-muted-foreground text-xs">
            Was in store + Came in − Sold = Left. Came in = items brought into the store in these days
            (item requests, transfers and bought items). Paid = the order has been paid. Unpaid = the
            order is still open. Cancelled orders and orders charged to an organisation account are not
            counted. The store numbers come from the item&apos;s recipe, or the store item with the same
            name (each card says which). &quot;No recipe or store item&quot; means the item is not linked
            to the store yet: add a recipe to it in Menu, or give the store item the same name.
          </p>
        </>
      )}
    </div>
  );
}

/** Paid (green) and Unpaid (red, only when something is unpaid), one short line each. */
function PaidUnpaid({ paid, unpaid, owing }: { paid: string; unpaid: string; owing: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <PayPill label="Paid" value={paid} cls="bg-success-soft text-success" dot="bg-success" />
      <PayPill
        label="Unpaid"
        value={unpaid}
        cls={owing ? "bg-destructive-soft text-destructive" : "bg-muted text-muted-foreground"}
        dot={owing ? "bg-destructive" : "bg-muted-foreground/40"}
      />
    </div>
  );
}

function PayPill({ label, value, cls, dot }: { label: string; value: string; cls: string; dot: string }) {
  return (
    <div className={`min-w-0 rounded-xl px-3 py-1.5 ${cls}`}>
      <p className="flex items-center gap-1.5 text-xs font-bold">
        <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${dot}`} />
        {label}
      </p>
      <p className="truncate text-base font-bold tabular-nums" title={value}>
        {value}
      </p>
    </div>
  );
}

/** A total with its paid and unpaid parts underneath. */
function SplitStatCard({
  label,
  split,
  show,
  icon,
}: {
  label: string;
  split: Split;
  show: (n: number) => string;
  icon: React.ReactNode;
}) {
  return (
    <div className="bg-card shadow-soft space-y-3 rounded-2xl p-4">
      <div className="flex items-center gap-2">
        {icon}
        <p className="text-foreground min-w-0 flex-1 truncate text-base font-bold">{label}</p>
        <p className="text-2xl font-bold tabular-nums">{show(split.all)}</p>
      </div>
      <PaidUnpaid paid={show(split.paid)} unpaid={show(split.unpaid)} owing={split.unpaid > 0} />
    </div>
  );
}

function CountPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "success" | "danger";
}) {
  const cls =
    tone === "success"
      ? "bg-success-soft text-success"
      : tone === "danger"
        ? "bg-destructive-soft text-destructive"
        : "bg-muted text-foreground";
  return (
    <span className={`rounded-full px-3.5 py-1.5 text-sm font-bold ${cls}`}>
      {label}: <span className="tabular-nums">{value.toLocaleString()}</span>
    </span>
  );
}

/** One item sold, as a short card: name, was − sold = left, paid and unpaid. */
function ItemCard({
  rank,
  row,
  store,
}: {
  rank: number;
  row: AggregatedItemRow;
  store: StoreCount;
}) {
  const priceEach = row.qtySold > 0 ? row.revenue / row.qtySold : 0;
  const top = rank <= 3;

  // The word says it too, so the colour is never the only sign.
  let leftLabel = "Left";
  let leftCls = "text-muted-foreground";
  if (store.left !== null) {
    if (store.left <= 0) {
      leftLabel = "None left";
      leftCls = "text-destructive";
    } else if (store.low) {
      leftLabel = "Running low";
      leftCls = "text-warning";
    } else {
      leftCls = "text-success";
    }
  }
  const num = (n: number | null) => (n === null ? "—" : n.toLocaleString());
  // Where the store number comes from, or why there is none.
  const storeNote = store.left === null ? store.note : store.from;
  const money = (qty: number, birr: number) => `${qty.toLocaleString()} · ${formatETB(birr)}`;

  return (
    <div className="bg-card shadow-soft flex flex-col gap-4 rounded-2xl p-5">
      <div className="flex items-center gap-3">
        <span
          className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums ${
            top ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
          }`}>
          {rank}
        </span>
        <div className="min-w-0 flex-1">
          <p data-no-translate className="text-foreground text-lg leading-snug font-bold break-words">
            {row.item}
          </p>
          <p className="text-muted-foreground truncate text-sm font-semibold">{t("{humanize} · {value} each", { humanize: humanize(row.unit), value: row.qtySold > 0 ? formatETB(priceEach) : "—" })}</p>
        </div>
        <p className="shrink-0 text-lg font-bold tabular-nums">{formatETB(row.revenue)}</p>
      </div>

      {/* Store before and after: was + came in − sold = left */}
      <div>
        <div className="bg-muted/50 grid grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] items-end rounded-xl px-1 py-3 text-center">
          <StoreNumber label="Was in store" value={num(store.was)} />
          <Sign>+</Sign>
          <StoreNumber label="Came in" value={num(store.cameIn)} cls="text-[#0b7d86]" />
          <Sign>−</Sign>
          <StoreNumber label="Sold" value={row.qtySold.toLocaleString()} cls="text-primary" />
          <Sign>=</Sign>
          <StoreNumber label={leftLabel} value={num(store.left)} cls={leftCls} />
        </div>
        <p className="text-muted-foreground mt-1.5 truncate text-xs" title={storeNote}>
          {storeNote}
        </p>
      </div>

      <div className="mt-auto">
        <PaidUnpaid
          paid={money(row.paidQty, row.paidMoney)}
          unpaid={money(row.unpaidQty, row.unpaidMoney)}
          owing={row.unpaidQty > 0}
        />
      </div>
    </div>
  );
}

function StoreNumber({ label, value, cls = "text-foreground" }: { label: string; value: string; cls?: string }) {
  return (
    <div className={`min-w-0 px-1 ${cls}`}>
      <p className="text-[13px] leading-tight font-bold">{label}</p>
      <p className="mt-1 text-xl leading-tight font-bold tabular-nums">{value}</p>
    </div>
  );
}

/** + − = between the store numbers. */
function Sign({ children }: { children: React.ReactNode }) {
  return (
    <span aria-hidden className="text-muted-foreground pb-0.5 text-lg font-bold">
      {children}
    </span>
  );
}

/** 25/12/2026, as on the cashier's paper. */
const slashDay = (iso: string) => iso.split("-").reverse().join("/");

const niceDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
