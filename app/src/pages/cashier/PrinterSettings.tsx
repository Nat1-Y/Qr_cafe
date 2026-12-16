import { tn } from '@/i18n';
import { t } from "@/i18n";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from "@/i18n/toast";
import api from '@/application';
import {
  Printer,
  RefreshCw,
  ArrowLeft,
  Zap,
  AlertTriangle,
  Plus,
  Trash2,
  ChevronDown,
  Layers,
  Lock,
  KeyRound,
  Receipt,
  type IconType,
} from "@/components/icons";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { tones, toneCycle, type Tone } from '@/lib/tones';
import BranchBadge from '@/components/common/BranchBadge';

import {
  PRINTER_STORAGE_KEY,
  PRINTER_DEPARTMENT_STORAGE_KEY,
  PRINT_COPIES_STORAGE_KEY,
  getPrinterDepartmentMap,
  setPrinterDepartment,
  getActivePrinterName,
  getPrinterForDepartment,
  getPrintCopies,
  getDepartmentConfigMap,
  setDepartmentConfig,
  replaceDepartmentConfigMap,
  createStationId,
  getSimplePrintMode,
  setSimplePrintMode,
  isNumberOnly,
  getTicketShowPrices,
  setTicketShowPrices,
  PAPER_SIZES,
  getPaperSize,
  setPaperSize,
  type DepartmentStation,
  type DepartmentPrintConfig,
} from '@/infrastructure/printing/printer-config';
import { getApproximateServerDate } from '@/shared/utils/serverTime';
import { friendlyError } from '@/lib/errors';
import { printReceiptImage, resolveThermalPrinterName } from '@/utils/receipt/thermal-printer';
import { renderReceiptImages, sampleTicketBlocks } from '@/utils/receiptImage';

export {
  PRINTER_STORAGE_KEY,
  PRINTER_DEPARTMENT_STORAGE_KEY,
  PRINT_COPIES_STORAGE_KEY,
  getPrinterDepartmentMap,
  setPrinterDepartment,
  getActivePrinterName,
  getPrinterForDepartment,
  getPrintCopies,
};

function normalizeDepartment(value: string) {
  return String(value || '').trim().toLowerCase();
}

interface DepartmentOption {
  name: string;
  slug: string;
}

function normalizeDepartmentOption(department: any): DepartmentOption | null {
  const slug = normalizeDepartment(department?.slug || department?.name || '');
  const name = String(department?.name || slug || '').trim().replace(/_/g, ' ');

  if (!slug || !name) return null;

  return { name, slug };
}

// ─── Types ────────────────────────────────────────────────────────────────────
interface PrinterInfo {
  name: string;
  interface_type?: string;
  identifier?: string;
  status?: string;
}

// ─── Status badge helpers ─────────────────────────────────────────────────────
function statusColor(status?: string) {
  switch ((status || '').toLowerCase()) {
    case 'idle':    return 'bg-success';
    case 'printing': return 'bg-info';
    case 'disabled': return 'bg-destructive';
    default:        return 'bg-warning';
  }
}
function statusPillClass(status?: string) {
  switch ((status || '').toLowerCase()) {
    case 'idle':    return 'bg-success-soft text-success';
    case 'printing': return 'bg-info-soft text-info';
    case 'disabled': return 'bg-destructive-soft text-destructive';
    default:        return 'bg-warning-soft text-warning';
  }
}
function statusLabel(status?: string) {
  const s = (status || '').toLowerCase();
  if (s === 'idle') return 'Ready to print';
  if (s === 'printing') return 'Printing';
  if (s === 'disabled') return 'Turned off';
  return 'Not known';
}

// ─── Component ────────────────────────────────────────────────────────────────
const PrinterSettingsContent: React.FC = () => {
  const navigate = useNavigate();

  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [availableDepartments, setAvailableDepartments] = useState<DepartmentOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [testingPrinter, setTestingPrinter] = useState<string | null>(null);

  const [departmentConfigs, setDepartmentConfigs] = useState<Record<string, DepartmentPrintConfig>>(getDepartmentConfigMap());
  const [expandedDept, setExpandedDept] = useState<string | null>(null);
  const [simplePrintMode, setSimplePrintModeState] = useState<boolean>(getSimplePrintMode());
  const [ticketShowPrices, setTicketShowPricesState] = useState<boolean>(getTicketShowPrices());

  const [paperSize, setPaperSizeState] = useState<number>(getPaperSize());
  // The size shown in the picture: the last one picked anywhere on this page.
  const [sampleSize, setSampleSize] = useState<number>(getPaperSize());
  const [printingSample, setPrintingSample] = useState(false);

  const handlePaperSize = (size: number) => {
    setPaperSize(size);
    setPaperSizeState(size);
    setSampleSize(size);
  };

  const handlePrintSample = async () => {
    setPrintingSample(true);
    try {
      const printerName = await resolveThermalPrinterName();
      if (!printerName) {
        toast.error('No printer found. Check the printer is on and plugged in.');
        return;
      }
      await printReceiptImage(printerName, sampleTicketBlocks(), sampleSize);
      toast.success(t('Sample sent to "{printer}"', { printer: printerName }), { duration: 2000 });
    } catch (err) {
      console.error('[PrinterSettings] Sample print failed:', err);
      toast.error("The sample didn't print. Check the printer is on and has paper.");
    } finally {
      setPrintingSample(false);
    }
  };

  const handleToggleSimplePrintMode = (enabled: boolean) => {
    setSimplePrintMode(enabled);
    setSimplePrintModeState(enabled);
    toast.success(
      enabled
        ? 'Simple printing on. Orders with no printer set print on the main printer.'
        : 'Simple printing off. Sections with no printer set will not print.',
      { duration: 2500 },
    );
  };

  const handleToggleTicketShowPrices = (enabled: boolean) => {
    setTicketShowPrices(enabled);
    setTicketShowPricesState(enabled);
    toast.success(
      enabled
        ? 'Prices will print on kitchen tickets'
        : 'Prices hidden on kitchen tickets',
      { duration: 2500 },
    );
  };

  // Debounced push of the whole routing map to the branch backend. Local
  // storage is always written synchronously by the change handlers; this just
  // mirrors the result up so it persists across reinstalls and devices.
  const routingSyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushRoutingToBackend = useCallback(() => {
    if (routingSyncTimer.current) clearTimeout(routingSyncTimer.current);
    routingSyncTimer.current = setTimeout(() => {
      routingSyncTimer.current = null;
      api.settings.updatePrinterRoutingSettings(getDepartmentConfigMap()).catch(() => {
        /* best-effort — config is already saved locally */
      });
    }, 800);
  }, []);
  useEffect(() => () => {
    // Leaving right after a change: send it now, or the next start would bring
    // back the old settings from the server.
    if (!routingSyncTimer.current) return;
    clearTimeout(routingSyncTimer.current);
    api.settings.updatePrinterRoutingSettings(getDepartmentConfigMap()).catch(() => {});
  }, []);

  // ── Load printers ──────────────────────────────────────────────────────────
  const loadPrinters = useCallback(async () => {
    setLoading(true);
    try {
      const { list_thermal_printers } = await import('tauri-plugin-thermal-printer');
      const raw = (await list_thermal_printers()) as any[];
      const parsed: PrinterInfo[] = raw.map((p: any) =>
        typeof p === 'string' ? { name: p } : {
          name: p.name || p.printer || '',
          interface_type: p.interface_type,
          identifier: p.identifier,
          status: p.status
        }
      );
      setPrinters(parsed);
    } catch (err: any) {
      console.error('[PrinterSettings] Failed to list printers:', err);
      toast.error("Couldn't find printers. Check the printer is on and plugged in, then try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDepartments = useCallback(async () => {
    try {
      const response = await api.menu.getMainCategories({ is_active: true });
      const payload = (response as any)?.data;
      const departments =
        payload?.data?.mainCategories ||
        payload?.mainCategories ||
        payload?.data ||
        [];

      setAvailableDepartments(
        Array.isArray(departments)
          ? departments.map(normalizeDepartmentOption).filter(Boolean) as DepartmentOption[]
          : [],
      );
    } catch (err) {
      console.error('[PrinterSettings] Failed to load departments:', err);
      setAvailableDepartments([]);
    }
  }, []);

  // Pull the branch routing config from the backend. If the backend already has
  // a map, it wins and we mirror it into local storage. If it's empty (nothing
  // saved yet), we seed it from whatever this device has locally rather than
  // wiping a device that was configured before this synced to the backend.
  const loadRouting = useCallback(async () => {
    try {
      const map = await api.settings.getPrinterRoutingSettings();
      if (map && typeof map === 'object' && Object.keys(map).length > 0) {
        replaceDepartmentConfigMap(map);
        setDepartmentConfigs(getDepartmentConfigMap());
      } else {
        const local = getDepartmentConfigMap();
        if (Object.keys(local).length > 0) {
          api.settings.updatePrinterRoutingSettings(local).catch(() => {});
        }
      }
    } catch (err) {
      console.warn('[PrinterSettings] Failed to load routing from backend:', err);
    }
  }, []);

  useEffect(() => {
    loadPrinters();
    loadDepartments();
    loadRouting();
  }, [loadDepartments, loadPrinters, loadRouting]);

  

  // ── Advanced station routing ─────────────────────────────────────────────────
  // A department can fan one order out to several stations (e.g. an Ethiopian
  // butchery: Butcher → Kitchen → Customer copy). Each station is its own ticket
  // to its own printer, all sharing the order number.
  const persistDepartmentConfig = (slug: string, config: DepartmentPrintConfig) => {
    setDepartmentConfig(slug, config);
    setDepartmentConfigs(getDepartmentConfigMap());
    pushRoutingToBackend();
  };

  const getConfigFor = (slug: string): DepartmentPrintConfig =>
    departmentConfigs[slug] || { printer: '', stations: [] };

  const handleSectionSize = (slug: string, size: number | undefined) => {
    persistDepartmentConfig(slug, { ...getConfigFor(slug), size });
    setSampleSize(size ?? paperSize);
  };

  const handleAddStation = (slug: string) => {
    const config = getConfigFor(slug);
    const station: DepartmentStation = {
      id: createStationId(),
      label: '',
      printer: printers[0]?.name || config.printer || '',
      copies: 1,
      showPrices: false,
    };
    persistDepartmentConfig(slug, { ...config, stations: [...config.stations, station] });
  };

  const handleUpdateStation = (slug: string, stationId: string, patch: Partial<DepartmentStation>) => {
    const config = getConfigFor(slug);
    persistDepartmentConfig(slug, {
      ...config,
      stations: config.stations.map((s) => (s.id === stationId ? { ...s, ...patch } : s)),
    });
  };

  const handleRemoveStation = (slug: string, stationId: string) => {
    const config = getConfigFor(slug);
    persistDepartmentConfig(slug, {
      ...config,
      stations: config.stations.filter((s) => s.id !== stationId),
    });
  };

  const handleApplyButcheryPreset = (slug: string) => {
    const config = getConfigFor(slug);
    const defaultPrinter = config.printer || printers[0]?.name || '';
    const stations: DepartmentStation[] = [
      { id: createStationId(), label: 'BUTCHER', printer: defaultPrinter, copies: 1, showPrices: false },
      { id: createStationId(), label: 'KITCHEN', printer: defaultPrinter, copies: 1, showPrices: false },
      { id: createStationId(), label: 'CUSTOMER COPY', printer: defaultPrinter, copies: 1, showPrices: false, numberOnly: true },
    ];
    persistDepartmentConfig(slug, { ...config, stations });
    toast.success('Butcher setup added. Now pick a printer for each place.', { duration: 2500 });
  };


  // ── Test print ─────────────────────────────────────────────────────────────
  const handleTestPrint = async (printerName: string) => {
    setTestingPrinter(printerName);
    try {
      const { print_thermal_printer } = await import('tauri-plugin-thermal-printer');

      const sections: any[] = [
        { Title: { text: 'PRINTER TEST' } },
        { Text: { text: `Printer: ${printerName}`, align: 'Center' } },
        { Text: { text: '--------------------------------', align: 'Center' } },
        {
          Table: {
            columns: 2,
            column_widths: [36, 12],
            truncate: true,
            header: [{ text: 'Item' }, { text: 'Status' }],
            body: [
              [{ text: 'Connection' }, { text: 'OK ✓' }],
              [{ text: 'Paper' }, { text: 'OK ✓' }],
              [{ text: 'Paper cut'   }, { text: 'Half' }],
            ]
          }
        },
        { Text: { text: '--------------------------------', align: 'Center' } },
        { Text: { text: `\n${getApproximateServerDate().toLocaleString()}\n`, align: 'Center' } },
        { Feed: { feed_type: 'lines', value: 3 } },
        { Cut: { mode: 'partial', feed: 0 } },
      ];

      await print_thermal_printer({
        printer: printerName,
        paper_size: 'Mm80',
        options: { code_page: 6, encode: 'WINDOWS_1252' },
        sections,
      } as any);

      toast.success(t('Test page sent to "{printer}"', { printer: printerName }), { duration: 2000 });
    } catch (err: any) {
      console.error('[PrinterSettings] Test print failed:', err);
      toast.error("The test page didn't print. Check the printer is on and has paper.", { duration: 2000 });
    } finally {
      setTestingPrinter(null);
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  const sectionsReady = availableDepartments.filter((d) => {
    const c = departmentConfigs[d.slug];
    return !!c && (!!c.printer || c.stations.length > 0);
  }).length;

  const summary: Array<{ label: string; value: string; hint: string; icon: IconType; tone: Tone }> = [
    {
      label: 'Printers found',
      value: loading ? '…' : String(printers.length),
      hint: loading ? 'Looking now' : printers.length === 0 ? 'Check power and cable' : 'On this till',
      icon: Printer,
      tone: tones.sky,
    },
    {
      label: 'Sections with a printer',
      value: availableDepartments.length === 0 ? '0' : `${sectionsReady} of ${availableDepartments.length}`,
      hint: 'Kitchen, bar and more',
      icon: Layers,
      tone: tones.mint,
    },
    {
      label: 'Simple printing',
      value: simplePrintMode ? 'On' : 'Off',
      hint: simplePrintMode ? 'Main printer is the backup' : 'No backup printer',
      icon: Zap,
      tone: tones.lilac,
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-10 p-4 md:p-8 lg:p-10">
      {/* ── Header ── */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Button variant="outline" size="icon" onClick={() => navigate(-1)} aria-label="Back" className="mt-1 shrink-0">
            <ArrowLeft />
          </Button>
          <div className="min-w-0">
            <p className="eyebrow mb-1">Till settings</p>
            <h1 className="text-[26px] font-medium leading-tight tracking-[-0.025em] text-foreground sm:text-title">
              Printers
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              See your printers, print a test page and choose where each section prints.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BranchBadge />
          <Button variant="outline" onClick={loadPrinters} disabled={loading}>
            <RefreshCw className={loading ? 'animate-spin' : undefined} />
            Look again
          </Button>
        </div>
      </div>

      {/* ── At a glance ── */}
      <section aria-label="At a glance" className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-5">
        {summary.map((s) => (
          <div
            key={s.label}
            className={cn('flex min-h-[148px] flex-col justify-between rounded-card p-6 text-white shadow-soft', s.tone.bold)}
          >
            <span className="grid size-11 place-items-center rounded-2xl bg-white/20">
              <s.icon className="size-6" />
            </span>
            <div className="mt-4">
              <p className="text-kpi leading-tight">{s.value}</p>
              <p className="mt-0.5 text-sm font-semibold">{s.label}</p>
              <p className="text-meta text-white/80">{s.hint}</p>
            </div>
          </div>
        ))}
      </section>

      {/* ── How tickets print ── */}
      <section className="space-y-4">
        <SectionTitle title="How tickets print" description="Two simple choices for this till." />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
          <ChoiceCard
            id="simple-printing"
            icon={Zap}
            tone={tones.lilac}
            title="Simple printing"
            description="When a section has no printer, its tickets print on the main printer."
            checked={simplePrintMode}
            onChange={handleToggleSimplePrintMode}
          />
          <ChoiceCard
            id="ticket-prices"
            icon={Receipt}
            tone={tones.sun}
            title="Prices on tickets"
            description="Show prices on tickets made by simple printing."
            checked={ticketShowPrices}
            onChange={handleToggleTicketShowPrices}
          />
        </div>
      </section>

      {/* ── Paper size ── */}
      <section className="space-y-4">
        <SectionTitle
          title="Paper size"
          description="Pick how big tickets print. 1X is normal, 0.5X is about half the paper, 2X is double. Each section can have its own size."
        />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-5">
          <div className="grid grid-cols-1 content-start gap-4 sm:grid-cols-2 sm:gap-5">
            <div className="flex items-center gap-4 rounded-card bg-card p-5 shadow-soft sm:col-span-2">
              <span className={cn('grid size-12 shrink-0 place-items-center rounded-2xl', tones.sky.tile, tones.sky.ink)}>
                <Receipt className="size-6" />
              </span>
              <div className="min-w-0 flex-1">
                <label htmlFor="paper-size-all" className="font-semibold text-foreground">All tickets and receipts</label>
                <p className="mt-0.5 text-meta text-muted-foreground">For this till. Used when a section has no size of its own.</p>
              </div>
              <PaperSizeSelect id="paper-size-all" value={paperSize} onChange={(size) => handlePaperSize(size ?? 1)} />
            </div>
            {availableDepartments.map((dept, i) => {
              const tone = toneCycle[i % toneCycle.length];
              return (
                <div key={dept.slug} className="flex items-center gap-3 rounded-card bg-card p-5 shadow-soft">
                  <span className={cn('grid size-10 shrink-0 place-items-center rounded-2xl', tone.tile, tone.ink)}>
                    <Layers className="size-5" />
                  </span>
                  <label
                    htmlFor={`paper-size-${dept.slug}`}
                    className="min-w-0 flex-1 truncate font-semibold capitalize text-foreground"
                  >
                    {dept.name}
                  </label>
                  <PaperSizeSelect
                    id={`paper-size-${dept.slug}`}
                    value={departmentConfigs[dept.slug]?.size}
                    inherit={t('Same as all ({size})', { size: `${paperSize}X` })}
                    onChange={(size) => handleSectionSize(dept.slug, size)}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex flex-col gap-4 rounded-card bg-card p-5 shadow-soft">
            <div>
              <p className="font-semibold text-foreground">{t('Sample at {size}', { size: `${sampleSize}X` })}</p>
              <p className="mt-0.5 text-meta text-muted-foreground">
                {sampleSize < 0.5
                  ? 'Very small. Print a sample first to check you can read it.'
                  : 'This is how a small order looks on the paper.'}
              </p>
            </div>
            <SamplePicture size={sampleSize} />
            <Button variant="soft" className="mt-auto w-full" disabled={printingSample} onClick={handlePrintSample}>
              {printingSample ? <RefreshCw className="animate-spin" /> : <Printer />}
              {printingSample ? 'Printing…' : 'Print a sample'}
            </Button>
          </div>
        </div>
      </section>

      {/* ── Printers ── */}
      <section className="space-y-4">
        <SectionTitle
          title="Your printers"
          description={
            loading
              ? 'Looking for printers…'
              : printers.length === 0
                ? 'No printers found yet.'
                : tn(printers.length, '{n} printer found. Print a test page to check each one.', '{n} printers found. Print a test page to check each one.')
          }
        />

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-[212px] animate-pulse rounded-card bg-card/70 shadow-soft" />
            ))}
          </div>
        ) : printers.length === 0 ? (
          <div className="flex flex-col items-center gap-4 rounded-card bg-card px-6 py-14 text-center shadow-soft">
            <span className={cn('breath grid size-16 place-items-center rounded-3xl', tones.sky.tile, tones.sky.ink)}>
              <Printer className="size-8" />
            </span>
            <div>
              <p className="text-section text-foreground">No printers found</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                Check the receipt printer is turned on and plugged in, then look again.
              </p>
              <p className="mt-2 text-meta text-muted-foreground">
                For the help team: run <code className="rounded bg-muted px-1">lpstat -p</code> to check.
              </p>
            </div>
            <Button onClick={loadPrinters}>
              <RefreshCw /> Look again
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-5">
            {printers.map((printer, i) => {
              const isTesting = testingPrinter === printer.name;
              const tone = toneCycle[i % toneCycle.length];
              return (
                <div key={printer.name} className="flex flex-col gap-5 rounded-card bg-card p-6 shadow-soft">
                  <div className="flex items-start justify-between gap-3">
                    <span className={cn('grid size-12 place-items-center rounded-2xl', tone.tile, tone.ink)}>
                      <Printer className="size-6" />
                    </span>
                    <PrinterStatusPill status={printer.status} />
                  </div>

                  <div className="min-w-0 space-y-1">
                    <p className="truncate text-base font-semibold text-foreground" title={printer.name}>
                      {printer.name}
                    </p>
                    {printer.interface_type && (
                      <p className="text-meta text-muted-foreground">{t("Connected by {interface_type}", { interface_type: printer.interface_type })}</p>
                    )}
                    {printer.identifier && (
                      <p className="truncate text-meta text-muted-foreground" title={printer.identifier}>{t("Printer code: {identifier}", { identifier: printer.identifier })}</p>
                    )}
                  </div>

                  <Button
                    variant="soft"
                    className="mt-auto w-full"
                    disabled={isTesting}
                    onClick={() => handleTestPrint(printer.name)}
                  >
                    {isTesting ? <RefreshCw className="animate-spin" /> : <Zap />}
                    {isTesting ? 'Printing…' : 'Print a test page'}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ── Sections: print at more than one place ── */}
      <section className="space-y-4">
        <SectionTitle
          title="Print at more than one place"
          description="Optional. Send one section's orders to more than one printer. Each place gets its own ticket with the same order number, for example butcher → kitchen → customer copy."
        />

        {availableDepartments.length === 0 ? (
          <div className="rounded-card bg-card px-6 py-10 text-center text-sm text-muted-foreground shadow-soft">
            No sections set up yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-5">
            {availableDepartments.map((dept, i) => {
              const config = departmentConfigs[dept.slug] || { printer: '', stations: [] };
              const stations = config.stations;
              const expanded = expandedDept === dept.slug;
              const tone = toneCycle[i % toneCycle.length];
              const status =
                stations.length > 0
                  ? tn(stations.length, '{n} place', '{n} places')
                  : config.printer
                    ? 'One ticket'
                    : 'No printer set';

              return (
                <div
                  key={dept.slug}
                  className={cn(
                    'overflow-hidden rounded-card bg-card shadow-soft transition-shadow',
                    expanded && 'col-span-full',
                  )}
                >
                  <button
                    type="button"
                    aria-expanded={expanded}
                    className="flex w-full items-center gap-4 p-5 text-left transition-colors hover:bg-row-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() => setExpandedDept(expanded ? null : dept.slug)}
                  >
                    <span className={cn('grid size-12 shrink-0 place-items-center rounded-2xl', tone.tile, tone.ink)}>
                      <Layers className="size-6" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold capitalize text-foreground">{dept.name}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-meta text-muted-foreground">
                        <span
                          className={cn(
                            'h-2 w-2 rounded-full',
                            stations.length > 0 || config.printer ? 'bg-success' : 'bg-muted-foreground/40',
                          )}
                        />
                        {status}
                      </span>
                    </span>
                    <ChevronDown
                      className={cn('h-5 w-5 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')}
                    />
                  </button>

                  {expanded && (
                    <div className="space-y-4 bg-muted/30 p-5">
                      {stations.length === 0 && (
                        <p className="text-sm text-muted-foreground">
                          This section prints one ticket on its printer. Add a place to print in more than one place.
                        </p>
                      )}

                      {stations.length > 0 && (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                          {stations.map((station, idx) => (
                            <div key={station.id} className="space-y-4 rounded-2xl bg-card p-5 shadow-soft">
                              <div className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    'grid size-8 place-items-center rounded-xl text-sm font-semibold',
                                    tone.tile,
                                    tone.ink,
                                  )}
                                >
                                  {idx + 1}
                                </span>
                                <span className="flex-1 text-sm font-semibold text-foreground">{t("Place {value}", { value: idx + 1 })}</span>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  onClick={() => handleRemoveStation(dept.slug, station.id)}
                                  aria-label={t("Remove place {value}", { value: idx + 1 })}
                                >
                                  <Trash2 />
                                </Button>
                              </div>

                              <div className="space-y-1.5">
                                <Label htmlFor={`label-${station.id}`}>Ticket name</Label>
                                <Input
                                  id={`label-${station.id}`}
                                  value={station.label}
                                  placeholder="Example: BUTCHER"
                                  onChange={(e) => handleUpdateStation(dept.slug, station.id, { label: e.target.value })}
                                />
                              </div>

                              <div className="space-y-1.5">
                                <Label htmlFor={`printer-${station.id}`}>Printer</Label>
                                <select
                                  id={`printer-${station.id}`}
                                  value={station.printer}
                                  onChange={(e) => handleUpdateStation(dept.slug, station.id, { printer: e.target.value })}
                                  className="h-10 w-full rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50"
                                >
                                  <option value="">Pick a printer…</option>
                                  {printers.map((p) => (
                                    <option key={p.name} value={p.name}>{p.name}</option>
                                  ))}
                                  {station.printer && !printers.some((p) => p.name === station.printer) && (
                                    <option value={station.printer}>{t("{printer} (not connected)", { printer: station.printer })}</option>
                                  )}
                                </select>
                              </div>

                              <div className="flex items-center justify-between gap-4">
                                <div className="flex items-center gap-2">
                                  <Label htmlFor={`copies-${station.id}`}>Copies</Label>
                                  <Input
                                    id={`copies-${station.id}`}
                                    type="number"
                                    min={1}
                                    max={10}
                                    value={station.copies}
                                    onChange={(e) =>
                                      handleUpdateStation(dept.slug, station.id, {
                                        copies: Math.max(1, Math.min(10, parseInt(e.target.value || '1', 10))),
                                      })
                                    }
                                    className="h-9 w-16"
                                  />
                                </div>
                                <div className="flex items-center gap-2">
                                  <span id={`prices-${station.id}`} className="text-meta font-medium text-foreground">
                                    Show prices
                                  </span>
                                  <Switch
                                    aria-labelledby={`prices-${station.id}`}
                                    checked={station.showPrices && !isNumberOnly(station)}
                                    disabled={isNumberOnly(station)}
                                    onCheckedChange={(value) =>
                                      handleUpdateStation(dept.slug, station.id, { showPrices: value })
                                    }
                                  />
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-4">
                                <span id={`number-${station.id}`} className="text-meta font-medium text-foreground">
                                  Print only the customer number
                                </span>
                                <Switch
                                  aria-labelledby={`number-${station.id}`}
                                  checked={isNumberOnly(station)}
                                  onCheckedChange={(value) =>
                                    handleUpdateStation(dept.slug, station.id, { numberOnly: value })
                                  }
                                />
                              </div>

                              <div className="flex items-center justify-between gap-4">
                                <label htmlFor={`size-${station.id}`} className="text-meta font-medium text-foreground">
                                  Paper size
                                </label>
                                <PaperSizeSelect
                                  id={`size-${station.id}`}
                                  value={station.size}
                                  inherit={t('Same as section ({size})', { size: `${config.size ?? paperSize}X` })}
                                  onChange={(size) => {
                                    handleUpdateStation(dept.slug, station.id, { size });
                                    setSampleSize(size ?? config.size ?? paperSize);
                                  }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="outline" onClick={() => handleAddStation(dept.slug)}>
                          <Plus /> Add place
                        </Button>
                        {stations.length === 0 && (
                          <Button variant="ghost" className="text-primary" onClick={() => handleApplyButcheryPreset(dept.slug)}>
                            <Layers /> Use butcher setup
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

// ─── Small pieces ─────────────────────────────────────────────────────────────
const SectionTitle: React.FC<{ title: string; description?: string }> = ({ title, description }) => (
  <div>
    <h2 className="text-section text-foreground">{title}</h2>
    {description && <p className="mt-0.5 max-w-3xl text-sm text-muted-foreground">{description}</p>}
  </div>
);

/** Sizes from 2X to 0.3X. With `inherit`, the first choice is "no size of its own". */
const PaperSizeSelect: React.FC<{
  id: string;
  value: number | undefined;
  inherit?: string;
  onChange: (size: number | undefined) => void;
}> = ({ id, value, inherit, onChange }) => (
  <select
    id={id}
    value={value ?? ''}
    onChange={(e) => onChange(e.target.value ? Number(e.target.value) : undefined)}
    className="h-10 max-w-[11rem] shrink-0 rounded-field border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-ring"
  >
    {inherit && <option value="">{inherit}</option>}
    {PAPER_SIZES.map((size) => (
      <option key={size} value={size}>
        {size === 1 ? t('1X (normal)') : `${size}X`}
      </option>
    ))}
  </select>
);

/** The sample ticket exactly as the printer gets it. */
const SamplePicture: React.FC<{ size: number }> = ({ size }) => {
  const [images, setImages] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    renderReceiptImages(sampleTicketBlocks(), size)
      .then((next) => {
        if (active) setImages(next);
      })
      .catch((err) => console.error('[PrinterSettings] Sample picture failed:', err));
    return () => {
      active = false;
    };
  }, [size]);
  return (
    <div className="max-h-[420px] overflow-y-auto rounded-2xl bg-muted/40 p-4">
      <div className="bg-white shadow-soft">
        {images.map((data, i) => (
          <img
            key={i}
            src={`data:image/png;base64,${data}`}
            alt={i === 0 ? t('Sample at {size}', { size: `${size}X` }) : ''}
            className="block w-full"
          />
        ))}
      </div>
    </div>
  );
};

const ChoiceCard: React.FC<{
  id: string;
  icon: IconType;
  tone: Tone;
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}> = ({ id, icon: Icon, tone, title, description, checked, onChange }) => (
  <div className="flex items-center gap-4 rounded-card bg-card p-5 shadow-soft">
    <span className={cn('grid size-12 shrink-0 place-items-center rounded-2xl', tone.tile, tone.ink)}>
      <Icon className="size-6" />
    </span>
    <div className="min-w-0 flex-1">
      <p id={`${id}-title`} className="font-semibold text-foreground">{title}</p>
      <p className="mt-0.5 text-meta text-muted-foreground">{description}</p>
    </div>
    <Switch aria-labelledby={`${id}-title`} checked={checked} onCheckedChange={onChange} />
  </div>
);

const PrinterStatusPill: React.FC<{ status?: string }> = ({ status }) => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-eyebrow',
      statusPillClass(status),
    )}
  >
    <span className={cn('h-1.5 w-1.5 rounded-full', statusColor(status))} />
    {statusLabel(status)}
  </span>
);

// ─── Password gate ──────────────────────────────────────────────────────────
// The owner sets a printer-settings password from the web dashboard. When one is
// configured for the branch, the cashier must enter it before the printer
// settings mount. This gate fails CLOSED: if we can't confirm with the server
// (and there's no mirrored answer) that access is allowed, we block rather than
// let someone in. The only way through is either "no password is set" or a
// correct password.
type GateState = 'checking' | 'locked' | 'unavailable' | 'unlocked';

const PrinterSettings: React.FC = () => {
  const navigate = useNavigate();
  const [gate, setGate] = useState<GateState>('checking');
  const [password, setPassword] = useState('');
  const [verifying, setVerifying] = useState(false);

  const checkStatus = useCallback(async () => {
    setGate('checking');
    try {
      const { is_set, determined } = await api.settings.getPrinterPasswordStatus();
      if (!determined) {
        // Couldn't establish whether a password is required — fail closed.
        setGate('unavailable');
        return;
      }
      setGate(is_set ? 'locked' : 'unlocked');
    } catch (err) {
      console.warn('[PrinterSettings] Failed to check printer password status:', err);
      setGate('unavailable');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await checkStatus();
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, [checkStatus]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setVerifying(true);
    try {
      const ok = await api.settings.verifyPrinterPassword(password);
      if (ok) {
        setGate('unlocked');
        setPassword('');
      } else {
        toast.error('Wrong password. Please try again.');
      }
    } catch (err) {
      console.error('[PrinterSettings] Password verification failed:', err);
      toast.error(friendlyError(err, "Couldn't check the password. Please try again."));
    } finally {
      setVerifying(false);
    }
  };

  if (gate === 'unlocked') {
    return <PrinterSettingsContent />;
  }

  const unavailable = gate === 'unavailable';
  const tone = unavailable ? tones.peach : tones.sky;

  return (
    <div className="flex items-start justify-center p-4 md:p-8">
      <div className="mt-10 w-full max-w-md rounded-card bg-card p-8 shadow-soft">
        <Button variant="ghost" size="icon-sm" onClick={() => navigate(-1)} aria-label="Back" className="-ml-2 -mt-2">
          <ArrowLeft />
        </Button>

        <div className="mt-2 flex flex-col items-center text-center">
          <span className={cn('breath grid size-16 place-items-center rounded-3xl', tone.tile, tone.ink)}>
            {unavailable ? <AlertTriangle className="size-8" /> : <Lock className="size-8" />}
          </span>
          <h1 className="mt-5 text-section text-foreground">
            {unavailable ? "Can't open printer settings" : 'Printer settings are locked'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {unavailable ? 'No internet. Connect and try again.' : 'Enter the password the owner set.'}
          </p>
        </div>

        <div className="mt-6">
          {gate === 'checking' ? (
            <div className="space-y-3">
              <div className="h-10 animate-pulse rounded-field bg-muted/50" />
              <div className="h-10 animate-pulse rounded-full bg-muted/50" />
            </div>
          ) : unavailable ? (
            <div className="space-y-4">
              <p className="text-center text-meta text-muted-foreground">
                We need internet to check if this branch has a printer password.
              </p>
              <Button type="button" variant="outline" className="w-full" onClick={checkStatus}>
                <RefreshCw />
                Try again
              </Button>
            </div>
          ) : (
            <form onSubmit={handleUnlock} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="printerSettingsPassword">Password</Label>
                <Input
                  id="printerSettingsPassword"
                  type="password"
                  autoFocus
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={verifying}
                  placeholder="Printer settings password"
                />
              </div>
              <Button type="submit" size="lg" className="w-full" disabled={verifying || !password}>
                {verifying ? <RefreshCw className="animate-spin" /> : <KeyRound />}
                {verifying ? 'Checking…' : 'Unlock'}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default PrinterSettings;
