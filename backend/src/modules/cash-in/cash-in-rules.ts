// Cash in: at closing time the control person (role "control_person") takes
// the CASH from each cashier and puts it in the safe. Telebirr, CBE and the
// other ways of paying go straight to the owner, so the control person never
// sees them.
//
// The owner turns a switch on each night. Only then does the control person
// see the cashiers. For each one he writes the paper bonos sold, one line per
// kind (name, how many, birr if known), and the cash he got, then taps "I received it". Only after
// that does he see the system's amount (orders in the system), so he counts
// for himself and can't copy the system's number. When
// no cashier has cash left to hand over, the switch turns itself off until the
// owner turns it on again (and after SWITCH_HOURS it is off anyway).
//
// Cash to hand over, per cashier = all cash they took since `start_at`
//                                  − the system amount of every handover so far.
// So a till that syncs late, or an order cancelled after a handover, simply
// shows up in the next handover: no money is counted twice or lost.
//
// Stored per branch in two system_settings keys (no new tables). Pure
// functions only — the service does the reading and writing.

export const SWITCH_KEY = "cash_in_switch";
export const RECORDS_KEY = "cash_in_records";
/** Changes the control person made to his expenses (what each was before). */
export const EDITS_KEY = "cash_in_expense_edits";

/** The owner's switch goes off by itself this long after it was turned on. */
export const SWITCH_HOURS = 12;
/** Most money in one handover (birr). */
export const MAX_AMOUNT = 100_000_000;
const MAX_RECORDS = 20_000;
const MAX_NOTE = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Key for cash taken with no person written on it. */
export const NO_CASHIER = "none";

export const round2 = (n: number) => Math.round(n * 100) / 100;

export class CashInInputError extends Error {}

export interface CashSwitch {
  /** From when cash counts at all (set the first time the switch is turned on). */
  start_at: string | null;
  /** When the owner turned it on; null = off. */
  on_at: string | null;
  on_by: string | null;
}

/** One kind of paper bono the cashier sold, e.g. "1 kilo" × 12 = 3,000 birr. */
export interface BonoLine {
  name: string;
  count: number;
  /** Birr for this line; null when the control person did not write it. */
  amount: number | null;
}

/** Most bono lines on one handover. */
export const MAX_BONO_LINES = 50;
const MAX_BONO_NAME = 60;
const MAX_BONO_COUNT = 1_000_000;

export interface CashRecord {
  id: string;
  /** The cashier (user id) or NO_CASHIER. */
  cashier_id: string;
  cashier_name: string | null;
  /** What the system said this cashier had to hand over. */
  system_cash: number;
  /** What the control person counted and took. */
  received: number;
  /** Bono total in birr: the sum of the lines' birr (null when no line has birr). */
  bono: number | null;
  /** Each kind of paper bono sold: its name, how many and (if written) the birr. */
  bonos: BonoLine[];
  at: string;
  by_id: string | null;
  by_name: string | null;
  note: string | null;
}

const isTime = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

export function parseSwitch(raw: string | null | undefined): CashSwitch {
  try {
    const v = raw ? JSON.parse(raw) : null;
    return {
      start_at: isTime(v?.start_at) ? v.start_at : null,
      on_at: isTime(v?.on_at) ? v.on_at : null,
      on_by: typeof v?.on_by === "string" ? v.on_by : null,
    };
  } catch {
    return { start_at: null, on_at: null, on_by: null };
  }
}

/** Is the switch on right now? (It goes off by itself after SWITCH_HOURS.) */
export function switchIsOn(s: CashSwitch, now = new Date()): boolean {
  if (!s.on_at) return false;
  return now.getTime() - Date.parse(s.on_at) < SWITCH_HOURS * 3_600_000;
}

export function parseRecords(raw: string | null | undefined): CashRecord[] {
  try {
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list
      .filter((r) => r && typeof r.id === "string" && typeof r.cashier_id === "string" && isTime(r.at))
      .map((r) => ({
        id: r.id,
        cashier_id: r.cashier_id,
        cashier_name: typeof r.cashier_name === "string" ? r.cashier_name : null,
        system_cash: round2(Number(r.system_cash) || 0),
        received: round2(Number(r.received) || 0),
        bono: r.bono == null || !Number.isFinite(Number(r.bono)) ? null : round2(Number(r.bono)),
        bonos: Array.isArray(r.bonos)
          ? r.bonos
              .filter((b: any) => b && typeof b.name === "string")
              .map((b: any) => ({
                name: b.name,
                count: Math.max(0, Math.round(Number(b.count) || 0)),
                amount: b.amount == null || !Number.isFinite(Number(b.amount)) ? null : round2(Number(b.amount)),
              }))
          : [],
        at: r.at,
        by_id: typeof r.by_id === "string" ? r.by_id : null,
        by_name: typeof r.by_name === "string" ? r.by_name : null,
        note: typeof r.note === "string" ? r.note : null,
      }));
  } catch {
    return [];
  }
}

export function serializeRecords(list: CashRecord[]): string {
  return JSON.stringify(list.slice(-MAX_RECORDS));
}

/** What an expense was before the control person changed it (one row per change). */
export type ExpenseEdit = {
  expense_id: string;
  at: string;
  by_name: string | null;
  old_what: string;
  old_amount: number;
};

export function parseEdits(raw: string | null | undefined): ExpenseEdit[] {
  try {
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list
      .filter((e) => e && typeof e.expense_id === "string" && isTime(e.at))
      .map((e) => ({
        expense_id: e.expense_id,
        at: e.at,
        by_name: typeof e.by_name === "string" ? e.by_name : null,
        old_what: typeof e.old_what === "string" ? e.old_what : "",
        old_amount: round2(Number(e.old_amount) || 0),
      }));
  } catch {
    return [];
  }
}

export function serializeEdits(list: ExpenseEdit[]): string {
  return JSON.stringify(list.slice(-MAX_RECORDS));
}

/** System amount already handed over, per cashier. */
export function handedOver(records: CashRecord[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of records) out.set(r.cashier_id, round2((out.get(r.cashier_id) ?? 0) + r.system_cash));
  return out;
}

/** Last handover time per cashier. */
export function lastHandover(records: CashRecord[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of records) {
    const was = out.get(r.cashier_id);
    if (!was || Date.parse(r.at) > Date.parse(was)) out.set(r.cashier_id, r.at);
  }
  return out;
}

/** Cash each cashier still has to hand over (taken − handed over). */
export function owedByCashier(taken: Map<string, number>, records: CashRecord[]): Map<string, number> {
  const given = handedOver(records);
  const out = new Map<string, number>();
  for (const id of new Set([...taken.keys(), ...given.keys()])) {
    out.set(id, round2((taken.get(id) ?? 0) - (given.get(id) ?? 0)));
  }
  return out;
}

/** The cashier key written on the request: a user id or NO_CASHIER. */
export function cleanCashierId(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (s === NO_CASHIER || UUID_RE.test(s)) return s;
  throw new CashInInputError("Choose a cashier.");
}

/** A money box: a number ≥ 0 (commas and spaces allowed), or null when empty or wrong. */
function moneyOf(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[\s,]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * The bono lines the control person typed: name + how many + birr (birr may be
 * empty). Fully empty lines are skipped; a half-written line is an error.
 */
export function cleanBonos(raw: unknown): BonoLine[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new CashInInputError("Write the name of each bono.");
  const filled = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== "";
  const out: BonoLine[] = [];
  for (const b of raw) {
    const name = typeof b?.name === "string" ? b.name.trim().replace(/\s+/g, " ").slice(0, MAX_BONO_NAME) : "";
    const hasCount = filled(b?.count);
    const hasAmount = filled(b?.amount);
    if (!name && !hasCount && !hasAmount) continue;
    if (!name) throw new CashInInputError("Write the name of each bono.");
    const count = Number(String(b?.count ?? "").replace(/[\s,]/g, ""));
    if (!hasCount || !Number.isInteger(count) || count <= 0) {
      throw new CashInInputError("Write how many were sold for each bono.");
    }
    const amount = moneyOf(b?.amount);
    if (hasAmount && amount == null) throw new CashInInputError("Write the birr as a number.");
    if (count > MAX_BONO_COUNT || (amount ?? 0) > MAX_AMOUNT) throw new CashInInputError("This amount is too big.");
    out.push({ name, count, amount: amount == null ? null : round2(amount) });
  }
  if (out.length > MAX_BONO_LINES) throw new CashInInputError("Too many bono lines.");
  return out;
}

/** The bono total: the sum of the lines' birr, or null when no line has birr. */
export function bonoTotal(lines: BonoLine[]): number | null {
  const priced = lines.filter((l) => l.amount != null);
  return priced.length ? round2(priced.reduce((sum, l) => sum + (l.amount ?? 0), 0)) : null;
}

/**
 * What the control person typed: the bono lines (each kind of paper bono sold),
 * the money received and an optional note. Older apps send one `bono` number.
 */
export function cleanReceive(body: any): { bono: number | null; bonos: BonoLine[]; amount: number; note: string | null } {
  const bonos = cleanBonos(body?.bonos);
  const bono = body?.bonos != null ? bonoTotal(bonos) : moneyOf(body?.bono);
  const amount = moneyOf(body?.amount);
  if (amount == null) throw new CashInInputError("Write the money you received.");
  if (amount > MAX_AMOUNT || (bono ?? 0) > MAX_AMOUNT) throw new CashInInputError("This amount is too big.");
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, MAX_NOTE) : "";
  return { bono: bono == null ? null : round2(bono), bonos, amount: round2(amount), note: note || null };
}

/** "1 kilo × 12, Tibs × 5" for alerts. */
export function bonoLinesText(lines: BonoLine[]): string {
  return lines.map((l) => `${l.name} × ${l.count}`).join(", ");
}

/** A small expense the control person paid (broker, nails, …): what for and how much. */
export function cleanExpense(body: any): { what: string; birr: number; cents: number } {
  const what = typeof body?.what === "string" ? body.what.trim().replace(/\s+/g, " ").slice(0, 200) : "";
  if (!what) throw new CashInInputError("Write what the money was for.");
  const raw = body?.amount;
  const amount = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(/[\s,]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) throw new CashInInputError("Write the money you paid.");
  if (amount > MAX_AMOUNT) throw new CashInInputError("This amount is too big.");
  const total = Math.round(amount * 100);
  return { what, birr: Math.floor(total / 100), cents: total % 100 };
}

/**
 * Where cash starts counting the first time the switch is turned on: the start
 * of that working day. A café open past midnight is still on yesterday's
 * work, so a switch turned on before 06:00 local time counts from yesterday.
 * `localDayStartUtc(day)` gives the UTC moment a local YYYY-MM-DD begins.
 */
export function firstStart(now: Date, localDay: (d: Date) => string, localDayStartUtc: (day: string) => Date): string {
  const sixHoursAgo = new Date(now.getTime() - 6 * 3_600_000);
  return localDayStartUtc(localDay(sixHoursAgo)).toISOString();
}
