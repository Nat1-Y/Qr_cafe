import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { t, tr } from '@/i18n';
import toast from '@/i18n/toast';
import api from '@/application';
import { RefreshCw, Printer } from '@/components/icons';
import PageHeader from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import EmptyState from '@/components/common/EmptyState';
import { getApproximateServerDate } from '@/shared/utils/serverTime';
import { getSessionUser } from '@/shared/utils/sessionUser';
import { localDbTables } from '@/db/localDb';
import { readRows } from '@/infrastructure/database/local-db-query';
import { sectionFinderFor } from '@/infrastructure/adapters/cashier-sections';
import { useSyncRefetch } from '@/hooks/useSyncRefetch';
import { sectionFinder, sectionKey, type SectionFinder } from '@/lib/sections';
import { daysOf, itemsSold, type DatePreset } from '@/lib/items-sold';
import { printItemsSold } from '@/utils/receiptPrinter';
import { isTauriRuntime } from '@/utils/receipt/thermal-printer';
import { getActivePrinterName } from '@/infrastructure/printing/printer-config';
import { formatETB, humanize } from '@/lib/format';

const PRINTER_STORAGE_KEY = 'items_sold_selected_printer';

const DATE_CHOICES: { value: DatePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'custom', label: 'Custom' },
  { value: 'range', label: 'Date range' },
];

const listOf = (resp: any, key: string): any[] => {
  const v = resp?.data?.data?.[key] ?? resp?.data?.[key] ?? resp?.data?.data ?? [];
  return Array.isArray(v) ? v : [];
};

const showDay = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

const amount = (n: number) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

/**
 * Cashier: what was sold, added up by section and item, for the days picked.
 * A section cashier sees only their sections (the orders come in already cut).
 */
export const CashierItemsSoldToday: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [printing, setPrinting] = useState(false);

  const [preset, setPreset] = useState<DatePreset>('today');
  const todayIso = daysOf('today', getApproximateServerDate()).from;
  const [customDay, setCustomDay] = useState(todayIso);
  const [rangeFrom, setRangeFrom] = useState(todayIso);
  const [rangeTo, setRangeTo] = useState(todayIso);
  const [section, setSection] = useState('all');

  const [orders, setOrders] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [find, setFind] = useState<SectionFinder>(() => sectionFinder());
  const [names, setNames] = useState<Map<string, string>>(new Map());

  const [printers, setPrinters] = useState<string[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState<string>(() => localStorage.getItem(PRINTER_STORAGE_KEY) || '');

  const range = useMemo(
    () => daysOf(preset, getApproximateServerDate(), { day: customDay, from: rangeFrom, to: rangeTo }),
    [preset, customDay, rangeFrom, rangeTo],
  );

  // Printers on this computer, so the cashier can choose where it prints.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    (async () => {
      try {
        const { list_thermal_printers } = await import('tauri-plugin-thermal-printer');
        const raw = (await list_thermal_printers()) as any[];
        const found = (Array.isArray(raw) ? raw : [])
          .map((p: any) => (typeof p === 'string' ? p : p?.name || p?.address || ''))
          .filter(Boolean) as string[];
        if (cancelled) return;
        setPrinters(found);
        setSelectedPrinter((prev) => {
          if (prev && found.includes(prev)) return prev;
          const active = getActivePrinterName();
          if (active && found.includes(active)) return active;
          return found[0] || prev;
        });
      } catch (e) {
        console.error('[ItemsSold] Could not list printers:', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const fetchData = useCallback(async () => {
    try {
      const [ordersResp, paymentsResp] = await Promise.all([
        // Company orders go on the company's credit, not cash sales.
        api.orders.getAll({ exclude_organization: '1', date_from: range.from, date_to: range.to }).catch(() => null),
        api.payments.getAll().catch(() => null),
      ]);
      const ord = listOf(ordersResp, 'orders');
      setOrders(ord);
      setPayments(listOf(paymentsResp, 'payments'));
      const finder = await sectionFinderFor(ord);
      setFind(() => finder);
      const saved = await readRows(localDbTables.mainCategories).catch(() => [] as any[]);
      setNames(new Map(saved.map((c: any) => [sectionKey(c.slug || c.name), String(c.name || c.slug)] as [string, string])));
    } catch (e) {
      console.error('[ItemsSold] Could not load:', e);
      toast.error("Couldn't load the items sold. Please try again.");
    }
  }, [range.from, range.to]);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      setLoading(true);
      await fetchData();
      if (alive) setLoading(false);
    };
    void run();
    return () => {
      alive = false;
    };
  }, [fetchData]);
  useSyncRefetch(() => void fetchData());

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  };

  const sectionName = useCallback(
    (key: string) => (key === 'other' ? tr('Other') : names.get(key) ?? humanize(key)),
    [names],
  );

  // Every section that sold something in these days: the section buttons.
  const allSections = useMemo(() => itemsSold(orders, payments, find, range), [orders, payments, find, range]);
  const report = useMemo(
    () => (section === 'all' ? allSections : itemsSold(orders, payments, find, range, section)),
    [allSections, orders, payments, find, range, section],
  );
  const sectionChoices = useMemo(() => {
    const keys = allSections.sections.map((s) => s.section);
    if (section !== 'all' && !keys.includes(section)) keys.push(section);
    return keys.sort((a, b) => sectionName(a).localeCompare(sectionName(b)));
  }, [allSections, section, sectionName]);

  const periodLabel = useMemo(() => {
    const choice = tr(DATE_CHOICES.find((c) => c.value === preset)?.label ?? 'Today');
    const days = range.from === range.to ? showDay(range.from) : `${showDay(range.from)} – ${showDay(range.to)}`;
    return preset === 'custom' || preset === 'range' ? days : `${choice} · ${days}`;
  }, [preset, range]);

  const handlePrint = async () => {
    if (printing) return;
    setPrinting(true);
    try {
      const me = getSessionUser();
      await printItemsSold(report, {
        periodLabel,
        sectionLabel: section === 'all' ? tr('All sections') : sectionName(section),
        cashierName: String(me?.full_name || me?.name || me?.username || '').trim() || undefined,
        sectionName,
        printerName: selectedPrinter,
      });
    } catch (e) {
      console.error('Items sold did not print:', e);
      toast.error("The report didn't print. Check the printer is on and has paper.");
    } finally {
      setPrinting(false);
    }
  };

  const pill = (active: boolean) =>
    `h-11 rounded-full px-5 text-base font-bold transition-colors ${
      active ? 'bg-primary text-primary-foreground shadow-soft' : 'bg-muted text-foreground hover:bg-muted/70'
    }`;

  return (
    <div className="p-4 md:p-8 space-y-6">
      <PageHeader
        title="Items sold"
        description="What was sold, by section. Pick the days and the section, then print."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {printers.length > 0 && (
              <select
                value={selectedPrinter}
                onChange={(e) => {
                  setSelectedPrinter(e.target.value);
                  localStorage.setItem(PRINTER_STORAGE_KEY, e.target.value);
                }}
                className="h-11 rounded-field bg-card px-3.5 text-sm text-foreground shadow-soft outline-none focus-visible:ring-4 focus-visible:ring-ring max-w-[200px]"
                title="Choose which printer to print the report on"
              >
                {printers.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <Button variant="outline" size="lg" onClick={handleRefresh} disabled={refreshing}>
              <RefreshCw className={`w-5 h-5 mr-2 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button size="lg" onClick={handlePrint} disabled={printing || loading}>
              <Printer className={`w-5 h-5 mr-2 ${printing ? 'animate-pulse' : ''}`} />
              Print
            </Button>
          </div>
        }
      />

      <div className="rounded-card bg-card shadow-soft p-5 space-y-5">
        <div className="space-y-3">
          <div className="text-sm font-bold text-muted-foreground">Days</div>
          <div className="flex flex-wrap gap-2">
            {DATE_CHOICES.map((c) => (
              <button key={c.value} type="button" className={pill(preset === c.value)} onClick={() => setPreset(c.value)}>
                {c.label}
              </button>
            ))}
          </div>
          {preset === 'custom' && (
            <Input type="date" value={customDay} max={todayIso} onChange={(e) => setCustomDay(e.target.value)} className="h-11 max-w-[220px] text-base" />
          )}
          {preset === 'range' && (
            <div className="flex flex-wrap items-center gap-3">
              <Input type="date" value={rangeFrom} max={todayIso} onChange={(e) => setRangeFrom(e.target.value)} className="h-11 max-w-[200px] text-base" />
              <span className="font-bold">–</span>
              <Input type="date" value={rangeTo} max={todayIso} onChange={(e) => setRangeTo(e.target.value)} className="h-11 max-w-[200px] text-base" />
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className="text-sm font-bold text-muted-foreground">Section</div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={pill(section === 'all')} onClick={() => setSection('all')}>
              All sections
            </button>
            {sectionChoices.map((key) => (
              <button key={key} type="button" className={pill(section === key)} onClick={() => setSection(key)}>
                {sectionName(key)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-28 w-full rounded-card" />
          <Skeleton className="h-72 w-full rounded-card" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-card bg-card shadow-soft p-5">
              <div className="text-sm font-bold text-muted-foreground">How many sold</div>
              <div className="mt-1 text-4xl font-extrabold text-foreground">{amount(report.qty)}</div>
            </div>
            <div className="rounded-card bg-card shadow-soft p-5">
              <div className="text-sm font-bold text-muted-foreground">Money</div>
              <div className="mt-1 text-4xl font-extrabold text-success">{formatETB(report.money)}</div>
            </div>
            <div className="rounded-card bg-card shadow-soft p-5">
              <div className="text-sm font-bold text-muted-foreground">Paid orders</div>
              <div className="mt-1 text-4xl font-extrabold text-foreground">{report.orders}</div>
            </div>
          </div>

          {report.sections.length === 0 ? (
            <div className="rounded-card bg-card shadow-soft">
              <EmptyState title="Nothing sold" description="Nothing was sold in these days." />
            </div>
          ) : (
            report.sections.map((s) => (
              <div key={s.section} className="rounded-card bg-card shadow-soft overflow-hidden">
                <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-4 bg-primary/5">
                  <div className="text-2xl font-extrabold text-foreground">{sectionName(s.section)}</div>
                  <div className="text-lg font-bold text-muted-foreground">
                    {t('{n} sold', { n: amount(s.qty) })} · <span className="text-success">{formatETB(s.money)}</span>
                  </div>
                </div>
                <table className="w-full">
                  <thead>
                    <tr className="text-left text-sm font-bold text-muted-foreground">
                      <th className="px-5 py-3">Item</th>
                      <th className="px-5 py-3 text-right">How many</th>
                      <th className="px-5 py-3 text-right">Birr</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.map((r) => (
                      <tr key={r.item} className="border-t border-border/50">
                        <td className="px-5 py-3 text-lg font-bold text-foreground">{r.item}</td>
                        <td className="px-5 py-3 text-right text-xl font-extrabold">{amount(r.qty)}</td>
                        <td className="px-5 py-3 text-right text-lg font-bold">{amount(r.money)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border">
                      <td className="px-5 py-3 text-lg font-extrabold">Total</td>
                      <td className="px-5 py-3 text-right text-xl font-extrabold">{amount(s.qty)}</td>
                      <td className="px-5 py-3 text-right text-lg font-extrabold text-success">{amount(s.money)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ))
          )}
        </>
      )}
    </div>
  );
};

export default CashierItemsSoldToday;
