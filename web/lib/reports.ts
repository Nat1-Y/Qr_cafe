import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { formatETB, humanize } from "./format";

// ---------------------------------------------------------------------------
// Types (ported from app/src/pages/Reports/types.ts)
// ---------------------------------------------------------------------------

export interface DailyStats {
  totalOrders: number;
  paidOrders: number;
  pendingOrders: number;
  voidedOrders: number;
  paidRevenue: number;
  cafeOrders: number;
  restaurantOrders: number;
  baristaOrders: number;
}

export interface WeeklyStats {
  totalOrders: number;
  paidOrders: number;
  pendingOrders: number;
  voidedOrders: number;
  paidRevenue: number;
  avgPaidOrderValue: number;
}

export interface MonthlyStats {
  totalOrders: number;
  paidOrders: number;
  pendingOrders: number;
  voidedOrders: number;
  paidRevenue: number;
  growth: number;
}

export interface TopItem {
  name: string;
  sold: number;
  revenue?: number;
}

export interface RevenueTrendPoint {
  label: string;
  revenue: number;
  orders: number;
}

export interface CategorySalesItem {
  name: string;
  quantity: number;
  revenue: number;
}

export interface HourlyPerformanceItem {
  hour: string;
  orders: number;
  revenue: number;
}

export interface RecentOrder {
  id: string;
  created_at: string;
  type: string;
  total_amount: string | number;
  derived_status: "paid" | "pending" | "voided";
  employee_name?: string | null;
  waiter_name?: string | null;
  employee_id?: number | null;
}

export interface ReportData {
  dailyStats: DailyStats;
  weeklyStats: WeeklyStats;
  monthlyStats: MonthlyStats;
  topItems: TopItem[];
  recentOrders: RecentOrder[];
  paymentMethods: Record<string, number>;
  revenueTrend: RevenueTrendPoint[];
  categorySales: CategorySalesItem[];
  hourlyPerformance: HourlyPerformanceItem[];
}

export interface SourceData {
  orders: any[];
  payments: any[];
  menuItems: any[];
}

// ---------------------------------------------------------------------------
// Constants (ported from app/src/pages/Reports/constants.ts)
// ---------------------------------------------------------------------------

export const INITIAL_REPORT_DATA: ReportData = {
  dailyStats: {
    totalOrders: 0,
    paidOrders: 0,
    pendingOrders: 0,
    voidedOrders: 0,
    paidRevenue: 0,
    cafeOrders: 0,
    restaurantOrders: 0,
    baristaOrders: 0,
  },
  weeklyStats: {
    totalOrders: 0,
    paidOrders: 0,
    pendingOrders: 0,
    voidedOrders: 0,
    paidRevenue: 0,
    avgPaidOrderValue: 0,
  },
  monthlyStats: {
    totalOrders: 0,
    paidOrders: 0,
    pendingOrders: 0,
    voidedOrders: 0,
    paidRevenue: 0,
    growth: 0,
  },
  topItems: [],
  recentOrders: [],
  paymentMethods: {},
  revenueTrend: [],
  categorySales: [],
  hourlyPerformance: [],
};

// ---------------------------------------------------------------------------
// Pure helpers (ported from app/src/pages/Reports/utils.ts).
// The desktop app used an approximate-server-clock; on the web we use the
// browser clock directly.
// ---------------------------------------------------------------------------

export const extractCollection = (response: any, key: string): any[] => {
  const direct = response?.[key];
  if (Array.isArray(direct)) return direct;

  const nested = response?.data?.[key];
  if (Array.isArray(nested)) return nested;

  const wrapped = response?.data?.data?.[key];
  if (Array.isArray(wrapped)) return wrapped;

  return [];
};

export const filterSourceDataByDateRange = (
  ordersRaw: any[],
  paymentsRaw: any[],
  menuItemsRaw: any[],
  fromRaw: string,
  toRaw: string,
) => {
  const orders = Array.isArray(ordersRaw) ? ordersRaw : [];
  const payments = Array.isArray(paymentsRaw) ? paymentsRaw : [];
  const menuItems = Array.isArray(menuItemsRaw) ? menuItemsRaw : [];

  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  const parseLocalDateOnly = (ymd: string) => {
    const s = String(ymd || "").trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const y = parseInt(m[1], 10);
    const mo = parseInt(m[2], 10);
    const da = parseInt(m[3], 10);
    if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(da)) return null;
    return new Date(y, mo - 1, da);
  };

  const rangeFrom = fromRaw ? parseLocalDateOnly(fromRaw) : null;
  const rangeTo = toRaw ? parseLocalDateOnly(toRaw) : null;
  const fromDt = rangeFrom ? startOfDay(rangeFrom) : null;
  const toDt = rangeTo ? endOfDay(rangeTo) : null;

  const withinRange = (iso: string) => {
    if (!fromDt && !toDt) return true;
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return false;
    if (fromDt && dt < fromDt) return false;
    if (toDt && dt > toDt) return false;
    return true;
  };

  return {
    orders: orders.filter((order) => withinRange(order?.created_at)),
    // paid_at is the real payment time; created_at is the sync time for payments
    // that came from an offline client, so it would misbucket them by date.
    payments: payments.filter((payment) =>
      withinRange(payment?.paid_at || payment?.created_at),
    ),
    menuItems,
  };
};

export const normalizeStatus = (s: string) => String(s || "").trim().toLowerCase();

export const isVoidedOrderStatus = (s: string) => {
  const st = normalizeStatus(s);
  return ["deleted", "canceled", "cancelled", "void", "voided"].includes(st);
};

export const normalizeId = (v: any) => (v == null ? null : String(v));

export const normalizeOrderType = (value: any) => {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "bakery" ? "cafe" : normalized;
};

export const toIsoIfValid = (value: any) => {
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
};

export const getLaterIso = (currentValue: any, nextValue: any) => {
  if (!currentValue) return nextValue || null;
  if (!nextValue) return currentValue || null;
  return new Date(currentValue) >= new Date(nextValue) ? currentValue : nextValue;
};

export const getEarlierIso = (currentValue: any, nextValue: any) => {
  if (!currentValue) return nextValue || null;
  if (!nextValue) return currentValue || null;
  return new Date(currentValue) <= new Date(nextValue) ? currentValue : nextValue;
};

export const getItemSubtotal = (it: any) => {
  const qty = parseFloat(it?.quantity || 0);
  const subtotal = parseFloat(it?.subtotal);
  if (Number.isFinite(subtotal)) return subtotal;
  const unitPrice = parseFloat(it?.unit_price);
  if (Number.isFinite(unitPrice) && qty > 0) return unitPrice * qty;
  const price = parseFloat(it?.price);
  if (Number.isFinite(price) && qty > 0) return price * qty;
  return 0;
};

export const makeGetItemDepartment = (menuItems: any[]) => {
  const menuMainCategoryById: { [key: number]: string } = {};
  menuItems.forEach((it) => {
    const id = it?.id != null ? it.id : null;
    if (id === "") return;
    const main = String(it?.main_category || "").trim().toLowerCase();
    if (!main) return;
    menuMainCategoryById[id as number] = main;
  });

  return (item: any) => {
    const menuId = item?.menu_item_id != null ? item.menu_item_id : null;
    const mapped =
      menuId !== null && menuId !== undefined && menuId !== ""
        ? String(menuMainCategoryById[menuId as number] || "").trim().toLowerCase()
        : "";
    return mapped;
  };
};

export const makeGetOrderSubtotalForUnit = (
  getItemDepartment: (item: any) => string | null,
) => {
  return (order: any, targetUnit: string) => {
    if (!order) return 0;
    const items = Array.isArray(order?.items) ? order.items : [];
    const orderFallback = String(order?.type || "").trim().toLowerCase();
    const fallbackDept = orderFallback === "bakery" ? "cafe" : orderFallback || null;
    let subtotal = 0;
    for (const it of items) {
      const dept = getItemDepartment(it) || fallbackDept;
      if (targetUnit && targetUnit !== "all" && dept !== targetUnit) continue;
      subtotal += getItemSubtotal(it);
    }
    if (!targetUnit || targetUnit === "all") {
      const total = parseFloat(order?.total_amount);
      return Number.isFinite(total) ? total : subtotal;
    }
    return subtotal;
  };
};

export const makeIsPaidOrder = (paidOrderIdSet: Set<string | null>) => {
  return (order: any) => {
    const oid = normalizeId(order?.id);
    if (oid && paidOrderIdSet.has(oid)) return true;
    const st = normalizeStatus(order?.status);
    const pst = normalizeStatus(order?.payment_status);
    return st === "paid" || st === "completed" || pst === "paid";
  };
};

export const calculateReportData = (
  ordersRaw: any[],
  paymentsRaw: any[],
  menuItemsRaw: any[],
  unitRaw: string,
  topItemsPeriodRaw = "selected_range",
): ReportData => {
  const unit = String(unitRaw || "all").trim().toLowerCase() || "all";
  const topItemsPeriod =
    String(topItemsPeriodRaw || "selected_range").trim().toLowerCase() || "selected_range";
  const orders = Array.isArray(ordersRaw) ? ordersRaw : [];
  const payments = Array.isArray(paymentsRaw) ? paymentsRaw : [];
  const menuItems = Array.isArray(menuItemsRaw) ? menuItemsRaw : [];

  const getItemDepartment = makeGetItemDepartment(menuItems);
  const getOrderSubtotalForUnit = makeGetOrderSubtotalForUnit(getItemDepartment);

  const paidPayments = payments.filter((p) => normalizeStatus(p?.status) === "paid");
  const paidOrderIdSet = new Set(
    paidPayments.map((p) => normalizeId(p?.order_id)).filter(Boolean),
  );
  const isPaidOrder = makeIsPaidOrder(paidOrderIdSet);

  const getDerivedStatus = (order: any) => {
    if (isVoidedOrderStatus(order?.status)) return "voided";
    if (isPaidOrder(order)) return "paid";
    return "pending";
  };

  const orderMatchesUnit = (order: any) => {
    if (unit === "all") return true;
    return getOrderSubtotalForUnit(order, unit) > 0;
  };

  const getOrderTotalForSelectedUnit = (order: any) => {
    if (!unit || unit === "all") return getOrderSubtotalForUnit(order, "all");
    return getOrderSubtotalForUnit(order, unit);
  };

  const now = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  const within = (iso: string, from: Date, to: Date) => {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return false;
    return dt >= from && dt <= to;
  };

  const todayFrom = startOfDay(now);
  const todayTo = endOfDay(now);
  const weekFrom = new Date(todayFrom);
  weekFrom.setDate(weekFrom.getDate() - 6);
  const monthFrom = new Date(todayFrom);
  monthFrom.setDate(monthFrom.getDate() - 29);

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

  const ordersToday = orders.filter((o) => within(o?.created_at, todayFrom, todayTo));
  const ordersWeek = orders.filter((o) => within(o?.created_at, weekFrom, todayTo));
  const ordersMonth = orders.filter((o) => within(o?.created_at, monthFrom, todayTo));

  const summarize = (list: any[]) => {
    const counts: { [key: string]: number } = { paid: 0, pending: 0, voided: 0 };
    const unitCounts = { cafe: 0, restaurant: 0, barista: 0 };
    let paidRevenue = 0;

    let considered = 0;
    for (const o of list) {
      if (!orderMatchesUnit(o)) continue;
      considered += 1;

      const status = getDerivedStatus(o);
      counts[status] = (counts[status] || 0) + 1;

      if (status === "paid") {
        paidRevenue += getOrderTotalForSelectedUnit(o);
      }

      if (unit === "all") {
        const cafeAmt = getOrderSubtotalForUnit(o, "cafe");
        const restAmt = getOrderSubtotalForUnit(o, "restaurant");
        const barAmt = getOrderSubtotalForUnit(o, "barista");
        if (cafeAmt > 0) unitCounts.cafe += 1;
        if (restAmt > 0) unitCounts.restaurant += 1;
        if (barAmt > 0) unitCounts.barista += 1;
      }
    }

    if (unit !== "all") {
      unitCounts.cafe = unit === "cafe" ? considered : 0;
      unitCounts.restaurant = unit === "restaurant" ? considered : 0;
      unitCounts.barista = unit === "barista" ? considered : 0;
    }

    const nonVoidedTotal = considered - (counts.voided || 0);
    return {
      totalOrders: nonVoidedTotal,
      paidOrders: counts.paid || 0,
      pendingOrders: counts.pending || 0,
      voidedOrders: counts.voided || 0,
      paidRevenue,
      cafeOrders: unitCounts.cafe,
      restaurantOrders: unitCounts.restaurant,
      baristaOrders: unitCounts.barista,
    };
  };

  const dailySummary = summarize(ordersToday);
  const weeklySummary = summarize(ordersWeek);
  const monthlySummary = summarize(ordersMonth);

  const avgPaidOrderValue =
    weeklySummary.paidOrders > 0 ? weeklySummary.paidRevenue / weeklySummary.paidOrders : 0;

  const revenuePrevMonth = orders
    .filter((o) => within(o?.created_at, prevMonthStart, prevMonthEnd))
    .filter((o) => orderMatchesUnit(o))
    .filter((o) => getDerivedStatus(o) === "paid")
    .reduce((sum, o) => sum + getOrderTotalForSelectedUnit(o), 0);

  const revenueThisMonth = orders
    .filter((o) => within(o?.created_at, monthStart, todayTo))
    .filter((o) => orderMatchesUnit(o))
    .filter((o) => getDerivedStatus(o) === "paid")
    .reduce((sum, o) => sum + getOrderTotalForSelectedUnit(o), 0);

  const growthPct =
    revenuePrevMonth > 0
      ? ((revenueThisMonth - revenuePrevMonth) / revenuePrevMonth) * 100
      : 0;

  const paymentMethods = paidPayments
    .filter((p) => {
      const oid = normalizeId(p?.order_id);
      if (!oid) return unit === "all";
      const order = orders.find((o) => normalizeId(o?.id) === oid);
      if (!order) return unit === "all";
      if (isVoidedOrderStatus(order?.status)) return false;
      return orderMatchesUnit(order);
    })
    .reduce((acc: { [key: string]: number }, payment) => {
      const method = String(payment?.payment_method || "unknown").trim().toLowerCase();
      acc[method] = (acc[method] || 0) + 1;
      return acc;
    }, {});

  const topItemMap = new Map<string, number>();
  const topItemRevenueMap = new Map<string, number>();
  const categorySalesMap = new Map<string, { name: string; quantity: number; revenue: number }>();
  const revenueTrendMap = new Map<string, { label: string; revenue: number; orders: number }>();
  const hourlyMap = new Map<number, { hour: string; orders: number; revenue: number }>();
  for (let hour = 0; hour < 24; hour += 1) {
    hourlyMap.set(hour, {
      hour: `${String(hour).padStart(2, "0")}:00`,
      orders: 0,
      revenue: 0,
    });
  }

  const formatDateKey = (value: any) => {
    const dt = new Date(value);
    if (Number.isNaN(dt.getTime())) return null;
    return dt.toISOString().slice(0, 10);
  };

  orders
    .filter((o) => orderMatchesUnit(o))
    .filter((o) => !isVoidedOrderStatus(o?.status))
    .forEach((o) => {
      const paid = getDerivedStatus(o) === "paid";
      const orderRevenue = paid ? getOrderTotalForSelectedUnit(o) : 0;
      const dateKey = formatDateKey(o?.created_at);
      if (dateKey) {
        const existing = revenueTrendMap.get(dateKey) || {
          label: new Date(dateKey).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
          }),
          revenue: 0,
          orders: 0,
        };
        existing.orders += 1;
        existing.revenue += orderRevenue;
        revenueTrendMap.set(dateKey, existing);
      }

      const hour = new Date(o?.created_at).getHours();
      if (Number.isFinite(hour) && hourlyMap.has(hour)) {
        const existing = hourlyMap.get(hour)!;
        existing.orders += 1;
        existing.revenue += orderRevenue;
      }

      const items = Array.isArray(o?.items) ? o.items : [];
      const orderFallback = String(o?.type || "").trim().toLowerCase();
      const fallbackDept = orderFallback === "bakery" ? "cafe" : orderFallback || null;
      items.forEach((it: any) => {
        const dept = getItemDepartment(it) || fallbackDept || "uncategorized";
        if (unit !== "all" && dept !== unit) return;
        const qty = parseFloat(it?.quantity || 0) || 0;
        const revenue = paid ? getItemSubtotal(it) : 0;
        const category =
          String(it?.category || it?.sub_category || dept || "Uncategorized").trim() ||
          "Uncategorized";
        const key = category.toLowerCase();
        const existing = categorySalesMap.get(key) || { name: category, quantity: 0, revenue: 0 };
        existing.quantity += qty;
        existing.revenue += revenue;
        categorySalesMap.set(key, existing);
      });
    });

  const topItemsSourceOrders = (() => {
    if (topItemsPeriod === "this_week") {
      return orders.filter((o) => within(o?.created_at, weekFrom, todayTo));
    }

    if (topItemsPeriod === "this_month") {
      return orders.filter((o) => within(o?.created_at, monthStart, todayTo));
    }

    return orders;
  })();

  const eligibleTopItemOrders = topItemsSourceOrders
    .filter((o) => orderMatchesUnit(o))
    .filter((o) => !isVoidedOrderStatus(o?.status));

  const topItemOrders = eligibleTopItemOrders.some((o) => getDerivedStatus(o) === "paid")
    ? eligibleTopItemOrders.filter((o) => getDerivedStatus(o) === "paid")
    : eligibleTopItemOrders;

  topItemOrders.forEach((o) => {
    const items = Array.isArray(o?.items) ? o.items : [];
    const orderFallback = String(o?.type || "").trim().toLowerCase();
    const fallbackDept = orderFallback === "bakery" ? "cafe" : orderFallback || null;
    items.forEach((it: any) => {
      if (unit !== "all") {
        const dept = getItemDepartment(it) || fallbackDept;
        if (dept !== unit) return;
      }
      const name = String(it?.menu_item_name || it?.name || "").trim();
      if (!name) return;
      const qty = parseFloat(it?.quantity || 0) || 0;
      const revenue = getItemSubtotal(it);
      const prev = topItemMap.get(name) || 0;
      const prevRevenue = topItemRevenueMap.get(name) || 0;
      topItemMap.set(name, prev + qty);
      topItemRevenueMap.set(name, prevRevenue + revenue);
    });
  });
  const topItems = Array.from(topItemMap.entries())
    .map(([name, sold]) => ({ name, sold, revenue: topItemRevenueMap.get(name) || 0 }))
    .sort((a, b) => (b.sold || 0) - (a.sold || 0))
    .slice(0, 8);

  const revenueTrend = Array.from(revenueTrendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([, point]) => point);

  const categorySales = Array.from(categorySalesMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 8);

  // Hourly performance is a time-of-day series: keep it chronological (00:00 →
  // 23:00) so the chart reads as a daily pattern rather than a top-N ranking.
  const hourlyPerformance = Array.from(hourlyMap.values())
    .filter((point) => point.orders > 0 || point.revenue > 0)
    .sort((a, b) => a.hour.localeCompare(b.hour));

  const recentOrders = orders
    .slice()
    .sort((a, b) => new Date(b?.created_at || 0).getTime() - new Date(a?.created_at || 0).getTime())
    .filter((o) => orderMatchesUnit(o))
    .slice(0, 10)
    .map((o) => ({
      ...o,
      derived_status: getDerivedStatus(o),
    }));

  return {
    dailyStats: dailySummary,
    weeklyStats: {
      ...weeklySummary,
      avgPaidOrderValue,
    },
    monthlyStats: {
      ...monthlySummary,
      paidRevenue: revenueThisMonth,
      growth: growthPct,
    },
    topItems,
    recentOrders,
    paymentMethods,
    revenueTrend,
    categorySales,
    hourlyPerformance,
  };
};

// ---------------------------------------------------------------------------
// Period stats — drives the single date-dependent summary card on the report
// page. Driven either by the Today / This Month / This Year toggle, or by an
// explicit date range from the page's date picker when one is supplied.
// ---------------------------------------------------------------------------

export type StatsPeriod = "today" | "month" | "year";

// An explicit window; either bound may be open (null) to leave that side
// unbounded, matching the date-picker's "from only" / "to only" behaviour.
export type StatsDateRange = { from: Date | null; to: Date | null };

export interface PeriodStats {
  totalOrders: number;
  paidOrders: number;
  pendingOrders: number;
  voidedOrders: number;
  paidRevenue: number;
  avgPaidOrderValue: number;
}

export const PERIOD_LABELS: Record<StatsPeriod, string> = {
  today: "Today",
  month: "This month",
  year: "This year",
};

export const getPeriodRange = (period: StatsPeriod, now: Date = new Date()) => {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  const to = endOfDay(now);
  if (period === "month") return { from: new Date(now.getFullYear(), now.getMonth(), 1), to };
  if (period === "year") return { from: new Date(now.getFullYear(), 0, 1), to };
  return { from: startOfDay(now), to };
};

export const calculatePeriodStats = (
  ordersRaw: any[],
  paymentsRaw: any[],
  menuItemsRaw: any[],
  unitRaw: string,
  period: StatsPeriod,
  range?: StatsDateRange | null,
): PeriodStats => {
  const unit = String(unitRaw || "all").trim().toLowerCase() || "all";
  const orders = Array.isArray(ordersRaw) ? ordersRaw : [];
  const payments = Array.isArray(paymentsRaw) ? paymentsRaw : [];
  const menuItems = Array.isArray(menuItemsRaw) ? menuItemsRaw : [];

  const getItemDepartment = makeGetItemDepartment(menuItems);
  const getOrderSubtotalForUnit = makeGetOrderSubtotalForUnit(getItemDepartment);
  const paidPayments = payments.filter((p) => normalizeStatus(p?.status) === "paid");
  const paidOrderIdSet = new Set(paidPayments.map((p) => normalizeId(p?.order_id)).filter(Boolean));
  const isPaidOrder = makeIsPaidOrder(paidOrderIdSet);

  const getDerivedStatus = (order: any) => {
    if (isVoidedOrderStatus(order?.status)) return "voided";
    if (isPaidOrder(order)) return "paid";
    return "pending";
  };
  const orderMatchesUnit = (order: any) => {
    if (unit === "all") return true;
    return getOrderSubtotalForUnit(order, unit) > 0;
  };
  const getOrderTotalForSelectedUnit = (order: any) =>
    unit === "all" ? getOrderSubtotalForUnit(order, "all") : getOrderSubtotalForUnit(order, unit);

  // An explicit range (from the date picker) takes precedence over the
  // Today / Month / Year toggle. Either bound may be open.
  const { from, to } = range ?? getPeriodRange(period);
  const within = (iso: string) => {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return false;
    if (from && dt < from) return false;
    if (to && dt > to) return false;
    return true;
  };

  let totalOrders = 0;
  let paidOrders = 0;
  let pendingOrders = 0;
  let voidedOrders = 0;
  let paidRevenue = 0;
  for (const o of orders) {
    if (!within(o?.created_at)) continue;
    if (!orderMatchesUnit(o)) continue;
    const status = getDerivedStatus(o);
    if (status === "voided") {
      voidedOrders += 1;
      continue;
    }
    totalOrders += 1;
    if (status === "paid") {
      paidOrders += 1;
      paidRevenue += getOrderTotalForSelectedUnit(o);
    } else {
      pendingOrders += 1;
    }
  }
  const avgPaidOrderValue = paidOrders > 0 ? paidRevenue / paidOrders : 0;
  return { totalOrders, paidOrders, pendingOrders, voidedOrders, paidRevenue, avgPaidOrderValue };
};

// ---------------------------------------------------------------------------
// PDF export for the "Foods & Drinks Sold" items table.
// ---------------------------------------------------------------------------

export interface ItemsSoldPdfRow {
  unit: string;
  item: string;
  qtySold: number;
  revenue: number;
  /** In the store before these sales; null = not linked to the store. */
  was?: number | null;
  /** Left in the store after these sales; null = not linked to the store. */
  left?: number | null;
  /** Number from paid / unpaid orders (when the page counts unpaid too). */
  paidQty?: number;
  unpaidQty?: number;
}

export function exportItemsSoldPdf(
  rows: ItemsSoldPdfRow[],
  meta: {
    periodLabel: string;
    unitFilter: string;
    foodQty: number;
    softQty: number;
    totalRevenue: number;
    totalQty: number;
    paidOrders: number;
    unpaidOrders?: number;
    paidMoney?: number;
    unpaidMoney?: number;
  },
) {
  const doc = new jsPDF();
  const withUnpaid = meta.unpaidOrders != null;
  const section = meta.unitFilter === "all" ? "All sections" : humanize(meta.unitFilter);

  doc.setFontSize(16);
  doc.text("Food & drinks sold", 14, 16);

  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(
    `Dates: ${meta.periodLabel}   |   Section: ${section}   |   Made: ${new Date().toLocaleString("en-GB")}`,
    14,
    23,
  );

  doc.setTextColor(0);
  doc.setFontSize(10);
  doc.text(`Food sold: ${meta.foodQty.toLocaleString()}`, 14, 32);
  doc.text(`Drinks sold: ${meta.softQty.toLocaleString()}`, 70, 32);
  if (withUnpaid) {
    doc.text(
      `Orders: paid ${meta.paidOrders.toLocaleString()}, unpaid ${meta.unpaidOrders!.toLocaleString()}`,
      126,
      32,
    );
    doc.text(
      `Value: ${formatETB(meta.totalRevenue)}  (paid ${formatETB(meta.paidMoney ?? 0)}, unpaid ${formatETB(meta.unpaidMoney ?? 0)})`,
      14,
      38,
    );
  } else {
    doc.text(`Paid orders: ${meta.paidOrders.toLocaleString()}`, 126, 32);
    doc.text(`Money taken in: ${formatETB(meta.totalRevenue)}`, 14, 38);
  }

  const share = (v: number) =>
    meta.totalRevenue > 0 ? `${((v / meta.totalRevenue) * 100).toFixed(1)}%` : "-";
  const left = (r: ItemsSoldPdfRow) => (r.left == null ? "-" : r.left.toLocaleString());
  const was = (r: ItemsSoldPdfRow) => (r.was == null ? "-" : r.was.toLocaleString());

  if (withUnpaid) {
    const paidTotal = rows.reduce((s, r) => s + (r.paidQty ?? 0), 0);
    const unpaidTotal = rows.reduce((s, r) => s + (r.unpaidQty ?? 0), 0);
    autoTable(doc, {
      startY: 44,
      head: [["#", "Item", "Section", "Price each", "Was in store", "Sold", "Paid", "Unpaid", "Value", "Left"]],
      body: rows.map((r, i) => [
        String(i + 1),
        r.item,
        humanize(r.unit),
        r.qtySold > 0 ? formatETB(r.revenue / r.qtySold) : "-",
        was(r),
        r.qtySold.toLocaleString(),
        (r.paidQty ?? 0).toLocaleString(),
        (r.unpaidQty ?? 0).toLocaleString(),
        formatETB(r.revenue),
        left(r),
      ]),
      foot: [[
        "",
        "Total",
        "",
        "",
        "",
        meta.totalQty.toLocaleString(),
        paidTotal.toLocaleString(),
        unpaidTotal.toLocaleString(),
        formatETB(meta.totalRevenue),
        "",
      ]],
      showFoot: "lastPage",
      styles: { fontSize: 9 },
      headStyles: { fillColor: [11, 114, 208] },
      footStyles: { fillColor: [235, 243, 251], textColor: 0, fontStyle: "bold" },
      columnStyles: {
        0: { halign: "right" },
        3: { halign: "right" },
        4: { halign: "right" },
        5: { halign: "right" },
        6: { halign: "right" },
        7: { halign: "right" },
        8: { halign: "right" },
        9: { halign: "right" },
      },
    });
  } else {
    autoTable(doc, {
      startY: 44,
      head: [["#", "Item", "Section", "Price each", "Number sold", "Money taken in", "Share", "Left in store"]],
      body: rows.map((r, i) => [
        String(i + 1),
        r.item,
        humanize(r.unit),
        r.qtySold > 0 ? formatETB(r.revenue / r.qtySold) : "-",
        r.qtySold.toLocaleString(),
        formatETB(r.revenue),
        share(r.revenue),
        left(r),
      ]),
      foot: [["", "Total", "", "", meta.totalQty.toLocaleString(), formatETB(meta.totalRevenue), "100%", ""]],
      showFoot: "lastPage",
      styles: { fontSize: 9 },
      headStyles: { fillColor: [11, 114, 208] },
      footStyles: { fillColor: [235, 243, 251], textColor: 0, fontStyle: "bold" },
      columnStyles: {
        0: { halign: "right" },
        3: { halign: "right" },
        4: { halign: "right" },
        5: { halign: "right" },
        6: { halign: "right" },
        7: { halign: "right" },
      },
    });
  }

  const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const unitSlug = slugify(meta.unitFilter || "all") || "all";
  const periodSlug = slugify(meta.periodLabel) || "range";
  const todaySlug = new Date().toISOString().slice(0, 10);
  doc.save(`items-sold-${unitSlug}-${periodSlug}-${todaySlug}.pdf`);
}

// ---------------------------------------------------------------------------
// Where an order was placed (orders.source): guests by QR, waiters, cashiers.
// ---------------------------------------------------------------------------

export type OrderSourceKey = "qr" | "waiter" | "cashier";

export const ORDER_SOURCE_LABELS: Record<OrderSourceKey, string> = {
  qr: "Guests (QR)",
  waiter: "Waiters",
  cashier: "Cashiers",
};

export const orderSourceOf = (order: { source?: unknown; cashier_id?: unknown }): OrderSourceKey => {
  if (order?.source === "qr") return "qr";
  if (order?.source === "cashier" || (order?.source == null && order?.cashier_id)) return "cashier";
  return "waiter";
};

export interface SourceSales {
  key: OrderSourceKey;
  label: string;
  orders: number;
  paidOrders: number;
  revenue: number;
}

/** Orders and paid sales per source, for the "Where orders came from" split. */
export const salesBySource = (
  orders: Array<Record<string, unknown>>,
  payments: Array<Record<string, unknown>>,
): SourceSales[] => {
  const paidIds = new Set(
    payments.filter((p) => normalizeStatus(String(p?.status ?? "")) === "paid").map((p) => normalizeId(p?.order_id)),
  );
  const isPaid = makeIsPaidOrder(paidIds);
  const rows: Record<OrderSourceKey, SourceSales> = {
    qr: { key: "qr", label: ORDER_SOURCE_LABELS.qr, orders: 0, paidOrders: 0, revenue: 0 },
    waiter: { key: "waiter", label: ORDER_SOURCE_LABELS.waiter, orders: 0, paidOrders: 0, revenue: 0 },
    cashier: { key: "cashier", label: ORDER_SOURCE_LABELS.cashier, orders: 0, paidOrders: 0, revenue: 0 },
  };
  for (const o of orders) {
    if (isVoidedOrderStatus(String(o?.status ?? ""))) continue;
    const row = rows[orderSourceOf(o)];
    row.orders += 1;
    if (isPaid(o)) {
      row.paidOrders += 1;
      row.revenue += Number(o?.total_amount ?? 0) || 0;
    }
  }
  return [rows.qr, rows.waiter, rows.cashier];
};
