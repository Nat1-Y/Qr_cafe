import { isSectionPayment } from '@/lib/sections';
import { t } from "@/i18n";
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { RefreshCw, Printer, Coffee, TrendingUp } from "@/components/icons";
import toast from "@/i18n/toast";
import api from '@/application';
import PageHeader from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import StatsCard from '@/components/common/StatsCard';
import EmptyState from '@/components/common/EmptyState';
import {
  getApproximateServerDate,
  getApproximateServerDateString,
} from '@/shared/utils/serverTime';
import { printItemsSoldReport, ItemsSoldRow } from '@/utils/receiptPrinter';
import { isTauriRuntime } from '@/utils/receipt/thermal-printer';
import { getActivePrinterName } from '@/infrastructure/printing/printer-config';
import { formatETB, humanize } from '@/lib/format';

const PRINTER_STORAGE_KEY = 'items_sold_selected_printer';

const normalizeStatus = (s: string) => String(s || '').trim().toLowerCase();

const getItemSubtotal = (it: any) => {
  const qty = parseInt(it?.quantity, 10) || 0;
  const subtotal = parseFloat(it?.subtotal);
  if (Number.isFinite(subtotal)) return subtotal;
  const unitPrice = parseFloat(it?.unit_price);
  if (Number.isFinite(unitPrice) && qty > 0) return unitPrice * qty;
  const price = parseFloat(it?.price);
  if (Number.isFinite(price) && qty > 0) return price * qty;
  return 0;
};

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

/**
 * Cashier view of the items sold *today only* — aggregated by menu item across
 * all settled orders, with a thermal-print button for an end-of-day snapshot.
 */
export const CashierItemsSoldToday: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [printing, setPrinting] = useState(false);

  const [orders, setOrders] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);

  const [printers, setPrinters] = useState<string[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState<string>(
    () => localStorage.getItem(PRINTER_STORAGE_KEY) || '',
  );

  // Load the list of thermal printers so the cashier can pick which one to
  // print the report on, instead of it silently going to the auto-resolved one.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    (async () => {
      try {
        const { list_thermal_printers } = await import('tauri-plugin-thermal-printer');
        const raw = (await list_thermal_printers()) as any[];
        const names = (Array.isArray(raw) ? raw : [])
          .map((p: any) => (typeof p === 'string' ? p : p?.name || p?.address || ''))
          .filter(Boolean) as string[];
        if (cancelled) return;
        setPrinters(names);
        setSelectedPrinter((prev) => {
          if (prev && names.includes(prev)) return prev;
          const active = getActivePrinterName();
          if (active && names.includes(active)) return active;
          return names[0] || prev;
        });
      } catch (e) {
        console.error('[ItemsSold] Failed to list printers:', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelectPrinter = (name: string) => {
    setSelectedPrinter(name);
    if (name) localStorage.setItem(PRINTER_STORAGE_KEY, name);
    else localStorage.removeItem(PRINTER_STORAGE_KEY);
  };

  const menuMainCategoryById = useMemo(() => {
    const map: { [key: number]: string } = {};
    (Array.isArray(menuItems) ? menuItems : []).forEach((it) => {
      const id = it?.id != null ? it.id : null;
      if (id === '' || id == null) return;
      const main = String(it?.main_category || '').trim().toLowerCase();
      if (!main) return;
      map[id as number] = main;
    });
    return map;
  }, [menuItems]);

  const getItemDepartment = useCallback(
    (item: any) => {
      const menuId = item?.menu_item_id != null ? item.menu_item_id : null;
      if (menuId === null || menuId === undefined || menuId === '') return '';
      return String(menuMainCategoryById[menuId as number] || '').trim().toLowerCase();
    },
    [menuMainCategoryById],
  );

  const { todaysOrders, paidCount } = useMemo(() => {
    const ord = Array.isArray(orders) ? orders : [];
    const pay = Array.isArray(payments) ? payments : [];

    const paid = pay.filter((p) => normalizeStatus(p?.status) === 'paid');
    const paidOrderIdSet = new Set(
      // Money for one section doesn't make the whole order paid.
      paid.filter((p) => !isSectionPayment(p)).map((p) => String(p?.order_id ?? '')).filter(Boolean),
    );

    const isPaidOrder = (o: any) => {
      const id = o?.id != null ? String(o.id) : '';
      if (id && paidOrderIdSet.has(id)) return true;
      const st = normalizeStatus(o?.status);
      const pst = normalizeStatus(o?.payment_status);
      return st === 'paid' || pst === 'paid' || st === 'completed' || st === 'done';
    };

    const now = getApproximateServerDate();
    const from = startOfLocalDay(now);
    const to = endOfLocalDay(now);

    const withinToday = (o: any) => {
      const dt = toDate(o?.created_at || o?.updated_at);
      if (!dt) return false;
      return dt >= from && dt <= to;
    };

    return {
      paidCount: paid.length,
      todaysOrders: ord.filter(isPaidOrder).filter(withinToday),
    };
  }, [orders, payments]);

  const itemsRows = useMemo<ItemsSoldRow[]>(() => {
    const map = new Map<string, ItemsSoldRow>();

    for (const o of todaysOrders) {
      const items = Array.isArray(o?.items) ? o.items : [];
      for (const it of items) {
        const name = String(it?.menu_item_name || it?.name || '').trim();
        if (!name) continue;
        const unit = getItemDepartment(it);
        const qty = parseInt(it?.quantity, 10) || 0;
        const revenue = getItemSubtotal(it);
        const key = `${unit}__${name}`;

        const prev = map.get(key) || { unit, item: name, qtySold: 0, revenue: 0 };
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
      .sort((a, b) => (b.revenue || 0) - (a.revenue || 0));
  }, [todaysOrders, getItemDepartment]);

  const counts = useMemo(() => {
    const foodQty = itemsRows
      .filter((r) => r.unit === 'cafe' || r.unit === 'restaurant')
      .reduce((sum, r) => sum + (parseInt(String(r.qtySold), 10) || 0), 0);
    const softQty = itemsRows
      .filter((r) => r.unit === 'barista')
      .reduce((sum, r) => sum + (parseInt(String(r.qtySold), 10) || 0), 0);
    const totalRevenue = itemsRows.reduce((sum, r) => sum + (Number(r.revenue) || 0), 0);
    return { foodQty, softQty, totalRevenue };
  }, [itemsRows]);

  const fetchData = useCallback(async () => {
    try {
      const [ordersResp, paymentsResp, menuResp] = await Promise.all([
        // Organization orders settle on their own credit ledger, not as cash
        // sales — never count them toward an items-sold report.
        api.orders.getAll({ exclude_organization: '1' }).catch(() => null),
        api.payments.getAll().catch(() => null),
        api.menu.getAll().catch(() => null),
      ]);

      const ord =
        (ordersResp?.data?.data as any)?.orders ??
        (ordersResp as any)?.data?.orders ??
        ordersResp?.data?.data ??
        [];
      const pay =
        (paymentsResp?.data?.data as any)?.payments ??
        (paymentsResp as any)?.data?.payments ??
        paymentsResp?.data?.data ??
        [];
      const menu =
        (menuResp?.data?.data as any)?.menuItems ??
        (menuResp?.data?.data as any)?.items ??
        (menuResp as any)?.data?.menuItems ??
        (menuResp as any)?.data?.items ??
        menuResp?.data?.data ??
        [];

      setOrders(Array.isArray(ord) ? ord : []);
      setPayments(Array.isArray(pay) ? pay : []);
      setMenuItems(Array.isArray(menu) ? menu : []);
    } catch (e) {
      toast.error("Couldn't load today's items. Please try again.");
      setOrders([]);
      setPayments([]);
      setMenuItems([]);
    }
  }, []);

  useEffect(() => {
    const run = async () => {
      setLoading(true);
      await fetchData();
      setLoading(false);
    };
    run();
  }, [fetchData]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  };

  const handlePrint = async () => {
    if (printing) return;
    setPrinting(true);
    try {
      await printItemsSoldReport(itemsRows, {
        periodLabel: `Today · ${getApproximateServerDateString()}`,
        ordersCount: todaysOrders.length,
        printerName: selectedPrinter,
      });
    } catch (e) {
      console.error('Failed to print items sold report:', e);
      toast.error("The report didn't print. Check the printer is on and has paper.");
    } finally {
      setPrinting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-4 md:p-8 space-y-6">
        <Skeleton className="h-20 w-full rounded-card" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
        <Skeleton className="h-96 w-full rounded-card" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 space-y-6">
      <PageHeader
        title="Items sold today"
        description="Everything sold today, added up by item. Ready to print."
        actions={
          <div className="flex items-center gap-2">
            {printers.length > 0 && (
              <select
                value={selectedPrinter}
                onChange={(e) => handleSelectPrinter(e.target.value)}
                className="h-10 rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50 max-w-[180px]"
                title="Choose which printer to print the report on"
              >
                {printers.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing}>
              <RefreshCw className={`w-4 h-4 mr-2 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button size="sm" onClick={handlePrint} disabled={printing || itemsRows.length === 0}>
              <Printer className={`w-4 h-4 mr-2 ${printing ? 'animate-pulse' : ''}`} />
              Print
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatsCard
          title="Total food items sold"
          value={counts.foodQty}
          icon={<Coffee className="w-5 h-5" />}
          variant="success"
        />
        <StatsCard
          title="Total drinks sold"
          value={counts.softQty}
          icon={<TrendingUp className="w-5 h-5" />}
          variant="info"
        />
        <StatsCard
          title="Total money in"
          value={`${formatETB(Number(counts.totalRevenue || 0))}`}
          variant="default"
        />
      </div>

      <Card>
        <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
          <div>
            <CardTitle>Items sold today</CardTitle>
            <CardDescription>{t("{itemsRowsCount} different items", { itemsRowsCount: itemsRows.length })}</CardDescription>
          </div>
          <Badge variant="secondary">{t("Orders: {todaysOrdersCount} · Paid: {paidCount}", { todaysOrdersCount: todaysOrders.length, paidCount })}</Badge>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Section</TableHead>
                <TableHead>Item name</TableHead>
                <TableHead>Quantity sold</TableHead>
                <TableHead className="text-right">Money in</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {itemsRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4}>
                    <EmptyState
                      icon={<Coffee />}
                      title="No items sold today"
                      description="Nothing has been sold yet today."
                    />
                  </TableCell>
                </TableRow>
              ) : (
                itemsRows.map((r, idx) => (
                  <TableRow key={`${r.unit}-${r.item}-${idx}`}>
                    <TableCell className="text-muted-foreground font-semibold">
                      {humanize(r.unit)}
                    </TableCell>
                    <TableCell className="font-semibold text-sm text-foreground">
                      {r.item}
                    </TableCell>
                    <TableCell className="font-semibold text-sm">{r.qtySold}</TableCell>
                    <TableCell className="text-right font-semibold text-success">
                      {formatETB(Number(r.revenue || 0))}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
};

export default CashierItemsSoldToday;
