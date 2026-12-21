export const PRINTER_STORAGE_KEY = "app_selected_printer";
export const PRINTER_DEPARTMENT_STORAGE_KEY = "app_printer_department_map";
export const PRINT_COPIES_STORAGE_KEY = "cashier_print_copies";
export const SIMPLE_PRINT_MODE_STORAGE_KEY = "app_simple_print_mode";
export const TICKET_SHOW_PRICES_STORAGE_KEY = "app_ticket_show_prices";
export const PAPER_SIZE_STORAGE_KEY = "app_ticket_paper_size";
export const TABLET_DEPARTMENTS_STORAGE_KEY = "app_tablet_departments";

// Order tablets: the platform admin can switch a business from printed
// tickets to tablets in the kitchen and bar. Sections on a tablet print no
// ticket here (the customer's number paper still prints). The list comes with
// the printer settings from the server and is kept for when there is no internet.
const tabletKey = (value: unknown) =>
  String(value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "-");

export function setTabletDepartments(list: unknown) {
  try {
    const clean = Array.isArray(list) ? list.map(tabletKey).filter(Boolean) : [];
    localStorage.setItem(TABLET_DEPARTMENTS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    /* ignore */
  }
}

// With no internet the tablet can't get an order, so the till prints it on
// paper after all. What was printed is remembered here and sent along when the
// order syncs, so the tablet does not ask for the same food a second time.
const PAPER_KEY = "app_tablet_on_paper";
const PAPER_KEEP = 300;
export type PaperItem = { menu_item_id: string | null; note: string | null; quantity: number };

const readPaper = (): Array<[string, PaperItem[]]> => {
  try {
    const list = JSON.parse(localStorage.getItem(PAPER_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

/** `id`: an order id, or an added-items id. */
export function rememberOnPaper(id: string, items: any[]) {
  const clean = items.map((i) => ({
    menu_item_id: i?.menu_item_id ?? null,
    note: String(i?.note ?? "").trim() || null,
    quantity: Number(i?.quantity) || 0,
  }));
  try {
    const rest = readPaper().filter(([k]) => k !== id);
    localStorage.setItem(PAPER_KEY, JSON.stringify([...rest, [id, clean]].slice(-PAPER_KEEP)));
  } catch {
    /* ignore */
  }
}

export function paperItems(...ids: Array<string | null | undefined>): PaperItem[] {
  const want = new Set(ids.filter(Boolean).map(String));
  return readPaper().flatMap(([k, items]) => (want.has(k) ? items : []));
}

/** Is this section shown on an order tablet (so no paper ticket)? */
export function isTabletDepartment(dept: unknown): boolean {
  try {
    const list = JSON.parse(localStorage.getItem(TABLET_DEPARTMENTS_STORAGE_KEY) || "[]");
    return Array.isArray(list) && list.includes(tabletKey(dept) || "other");
  } catch {
    return false;
  }
}

/**
 * How big tickets print: 1 is the normal size, 0.5 is half the length, 2 is
 * double. The paper stays 80mm wide; the words, lines and gaps change size.
 */
export const PAPER_SIZES = [
  2, 1.75, 1.5, 1.25, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3,
] as const;

/** A saved size as a number, or undefined when there is none or it is wrong. */
export function coercePaperSize(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === "") return undefined;
  const n = Number(raw);
  return (PAPER_SIZES as readonly number[]).includes(n) ? n : undefined;
}

/** This till's size, used by everything that has no size of its own. */
export function getPaperSize(): number {
  try {
    return coercePaperSize(localStorage.getItem(PAPER_SIZE_STORAGE_KEY)) ?? 1;
  } catch {
    return 1;
  }
}

export function setPaperSize(size: number) {
  try {
    localStorage.setItem(PAPER_SIZE_STORAGE_KEY, String(size));
  } catch {
    /* ignore */
  }
}

/**
 * A single ticket destination for a department. A department with no stations
 * prints exactly one ticket to its primary `printer` (the original behaviour).
 * A department with stations fans out: one ticket per station, each to its own
 * printer, all carrying the same order number.
 *
 * Example — an Ethiopian butchery (ሥጋ ቤት) department routes to:
 *   [{ label: 'BUTCHER', showPrices: false },
 *    { label: 'KITCHEN', showPrices: false },
 *    { label: 'CUSTOMER COPY', numberOnly: true }]
 */
export interface DepartmentStation {
  id: string;
  label: string;
  printer: string;
  copies: number;
  showPrices: boolean;
  /**
   * Print only the customer's number on blank paper. Not set = decided by the
   * ticket name, so "CUSTOMER COPY" places set up before this existed change
   * without anyone opening the settings. Read it with `isNumberOnly`.
   */
  numberOnly?: boolean;
  /** Size of this place's paper. Not set = same as its section. */
  size?: number;
}

/** True when this place prints only the customer's number. */
export function isNumberOnly(
  station: Pick<DepartmentStation, "label" | "numberOnly">,
): boolean {
  return (
    station.numberOnly ??
    /customer|costumer|ከስተመር|ደንበኛ/i.test(station.label)
  );
}

export interface DepartmentPrintConfig {
  /** Primary printer — used when `stations` is empty, and as a fallback. */
  printer: string;
  /** Ordered ticket destinations. Empty = single ticket to `printer`. */
  stations: DepartmentStation[];
  /** Size of this section's paper. Not set = this till's size. */
  size?: number;
}

/** True when there is nothing worth keeping for a section. */
function isEmptyConfig(config: DepartmentPrintConfig): boolean {
  return !config.printer && config.stations.length === 0 && !config.size;
}

function normalizeDepartment(value: string) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

export function createStationId(): string {
  return `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function sizeField(raw: unknown): { size?: number } {
  const size = coercePaperSize(raw);
  return size ? { size } : {};
}

function coerceStation(raw: unknown): DepartmentStation | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const printer = String(r.printer || "").trim();
  const label = String(r.label || "").trim();
  if (!printer && !label) return null;

  const copies = Number(r.copies);
  return {
    id: String(r.id || "").trim() || createStationId(),
    label,
    printer,
    copies: Number.isFinite(copies) && copies > 0 ? Math.floor(copies) : 1,
    showPrices: Boolean(r.showPrices),
    ...(typeof r.numberOnly === "boolean" ? { numberOnly: r.numberOnly } : {}),
    ...sizeField(r.size),
  };
}

/**
 * Accepts both the legacy format (a bare printer name string) and the current
 * object format, so existing department→printer maps keep working after upgrade.
 */
function coerceConfig(raw: unknown): DepartmentPrintConfig {
  if (typeof raw === "string") {
    return { printer: raw.trim(), stations: [] };
  }
  const r = (raw ?? {}) as Record<string, unknown>;
  const printer = String(r.printer || "").trim();
  const stations = Array.isArray(r.stations)
    ? (r.stations.map(coerceStation).filter(Boolean) as DepartmentStation[])
    : [];
  return { printer, stations, ...sizeField(r.size) };
}

export function getDepartmentConfigMap(): Record<
  string,
  DepartmentPrintConfig
> {
  if (typeof window === "undefined") return {};

  try {
    const raw = window.localStorage?.getItem(PRINTER_DEPARTMENT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return {};

    return Object.entries(parsed).reduce<Record<string, DepartmentPrintConfig>>(
      (acc, [dept, value]) => {
        const normalizedDept = normalizeDepartment(dept);
        if (!normalizedDept) return acc;
        const config = coerceConfig(value);
        if (!isEmptyConfig(config)) {
          acc[normalizedDept] = config;
        }
        return acc;
      },
      {},
    );
  } catch {
    return {};
  }
}

function writeDepartmentConfigMap(map: Record<string, DepartmentPrintConfig>) {
  if (typeof window === "undefined") return;
  window.localStorage?.setItem(
    PRINTER_DEPARTMENT_STORAGE_KEY,
    JSON.stringify(map),
  );
}

/**
 * Replace the entire local config map — used to hydrate this device from the
 * branch config stored on the backend. Values are coerced through the same
 * normalizer as a fresh read, so a backend blob in either format is accepted.
 */
export function replaceDepartmentConfigMap(map: Record<string, unknown>) {
  if (typeof window === "undefined") return;
  const normalized = Object.entries(map || {}).reduce<
    Record<string, DepartmentPrintConfig>
  >((acc, [dept, value]) => {
    const slug = normalizeDepartment(dept);
    if (!slug) return acc;
    const config = coerceConfig(value);
    if (!isEmptyConfig(config)) acc[slug] = config;
    return acc;
  }, {});
  writeDepartmentConfigMap(normalized);
}

export function getDepartmentConfig(department: string): DepartmentPrintConfig {
  const normalizedDepartment = normalizeDepartment(department);
  return (
    getDepartmentConfigMap()[normalizedDepartment] || {
      printer: "",
      stations: [],
    }
  );
}

export function getDepartmentStations(department: string): DepartmentStation[] {
  return getDepartmentConfig(department).stations;
}

/** The paper size for one ticket: the place's, else the section's, else the till's. */
export function getTicketPaperSize(
  department: string,
  station?: Pick<DepartmentStation, "size">,
): number {
  return station?.size ?? getDepartmentConfig(department).size ?? getPaperSize();
}

export function setDepartmentConfig(
  department: string,
  config: DepartmentPrintConfig,
) {
  const normalizedDepartment = normalizeDepartment(department);
  if (!normalizedDepartment) return;

  const map = getDepartmentConfigMap();
  const next: DepartmentPrintConfig = {
    printer: String(config?.printer || "").trim(),
    stations: Array.isArray(config?.stations)
      ? (config.stations
          .map(coerceStation)
          .filter(Boolean) as DepartmentStation[])
      : [],
    ...sizeField(config?.size),
  };

  if (isEmptyConfig(next)) {
    delete map[normalizedDepartment];
  } else {
    map[normalizedDepartment] = next;
  }
  writeDepartmentConfigMap(map);
}

/**
 * Legacy view of the config: department slug → primary printer name. Preserved
 * for callers that only care about the single-printer assignment.
 */
export function getPrinterDepartmentMap(): Record<string, string> {
  return Object.entries(getDepartmentConfigMap()).reduce<
    Record<string, string>
  >((acc, [dept, config]) => {
    if (config.printer) acc[dept] = config.printer;
    return acc;
  }, {});
}

/**
 * Assign a single printer to a department (preserving any advanced stations).
 * Mirrors the original semantics: a printer serves one department at a time, so
 * reassigning it moves it off whatever department previously used it.
 */
export function setPrinterDepartment(department: string, printerName: string) {
  const normalizedDepartment = normalizeDepartment(department);
  const selectedPrinter = String(printerName || "").trim();
  const map = getDepartmentConfigMap();

  if (selectedPrinter) {
    Object.entries(map).forEach(([dept, config]) => {
      if (dept !== normalizedDepartment && config.printer === selectedPrinter) {
        map[dept] = { ...config, printer: "" };
        if (isEmptyConfig(map[dept]))
          delete map[dept];
      }
    });
  }

  if (normalizedDepartment) {
    const existing = map[normalizedDepartment] || { printer: "", stations: [] };
    const updated = { ...existing, printer: selectedPrinter };
    if (isEmptyConfig(updated)) {
      delete map[normalizedDepartment];
    } else {
      map[normalizedDepartment] = updated;
    }
  }

  writeDepartmentConfigMap(map);
}

export function getActivePrinterName(): string {
  const mappedPrinter = Object.values(getPrinterDepartmentMap()).find(Boolean);
  if (mappedPrinter) {
    return mappedPrinter;
  }

  return (
    localStorage.getItem(PRINTER_STORAGE_KEY) ||
    String(import.meta.env.VITE_PRINTER_NAME || "").trim()
  );
}

export function getPrinterForDepartment(department: string): string {
  const mappedPrinter = getDepartmentConfig(department).printer;
  return mappedPrinter || getActivePrinterName();
}

export function getPrintCopies(): number {
  const raw = localStorage.getItem(PRINT_COPIES_STORAGE_KEY);
  const n = parseInt(raw || "", 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/**
 * Simple printing mode. When enabled, order tickets ignore the per-department /
 * station routing map and all print to the single active printer — exactly the
 * printer the "Test print" button resolves (getActivePrinterName, falling back
 * to the first CUPS printer). Use this on sites where the department→printer map
 * is unconfigured or points at printer names that don't exist on the device, so
 * test prints succeed but order tickets silently route nowhere.
 */
export function getSimplePrintMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage?.getItem(SIMPLE_PRINT_MODE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSimplePrintMode(enabled: boolean) {
  if (typeof window === "undefined") return;
  try {
    if (enabled) {
      window.localStorage?.setItem(SIMPLE_PRINT_MODE_STORAGE_KEY, "1");
    } else {
      window.localStorage?.removeItem(SIMPLE_PRINT_MODE_STORAGE_KEY);
    }
  } catch {
    /* ignore */
  }
}

/**
 * Whether department / simple-fallback order tickets carry prices. Off by
 * default (kitchen/prep tickets stay price-free). This is a global toggle for
 * the single-ticket paths; advanced station routing keeps its own per-station
 * `showPrices` flag and is unaffected by this.
 */
export function getTicketShowPrices(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage?.getItem(TICKET_SHOW_PRICES_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setTicketShowPrices(enabled: boolean) {
  if (typeof window === "undefined") return;
  try {
    if (enabled) {
      window.localStorage?.setItem(TICKET_SHOW_PRICES_STORAGE_KEY, "1");
    } else {
      window.localStorage?.removeItem(TICKET_SHOW_PRICES_STORAGE_KEY);
    }
  } catch {
    /* ignore */
  }
}
