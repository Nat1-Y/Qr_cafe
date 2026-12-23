// Cash in: the control person takes each cashier's cash at closing time.
// Server: backend/src/modules/cash-in.
import { apiFetch } from "./api";

export const CONTROL_ROLE = "control_person";

export type CashSwitch = { on: boolean; on_at: string | null; start_at: string | null };

export type CashierCash = {
  cashier_id: string;
  name: string | null;
  /** null for the control person: he sees the system's cash only after he types his own count. */
  cash: number | null;
  payments: number;
  last_handover: string | null;
};

/** One kind of paper bono sold: "1 kilo" × 12 = 3,000 birr (birr may be missing). */
export type BonoLine = { name: string; count: number; amount: number | null };

export type CashRecord = {
  id: string;
  cashier_id: string;
  cashier_name: string | null;
  system_cash: number;
  received: number;
  /** Bono total in birr: the lines' birr added up (null when no birr was written). */
  bono: number | null;
  /** Each kind of paper bono sold (empty on old handovers). */
  bonos: BonoLine[];
  /** received − system (minus = money short). */
  difference: number;
  /** bono − system, or null. */
  bono_difference: number | null;
  at: string;
  by_name: string | null;
  note: string | null;
};

/** What an expense was before one change. */
export type ExpenseEdit = { at: string; by_name: string | null; old_what: string; old_amount: number };
export type MyExpense = { id: string; what: string; amount: number; at: string; edits: ExpenseEdit[] };
export type MyExpenses = { expenses: MyExpense[]; total: number };
/** An expense the control person wrote, for the owner and the F&B manager. */
export type ControlExpense = MyExpense & { by_name: string | null };
export type ControlExpenses = { expenses: ControlExpense[]; total: number };

export type CashToday = { switch: CashSwitch; cashiers: CashierCash[]; received: CashRecord[] };
export type CashHistory = { records: CashRecord[]; system_cash: number; received: number; difference: number };

const qs = (p: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][]).toString();
  return s ? `?${s}` : "";
};

export const CashIn = {
  today: (): Promise<CashToday> => apiFetch("/cash-in/today").then((d) => d.data),
  receive: (body: {
    cashier_id: string;
    bonos: { name: string; count: number; amount: number | null }[];
    amount: number;
    note?: string;
  }): Promise<{ record: CashRecord; all_done: boolean }> =>
    apiFetch("/cash-in/receive", { method: "POST", body: JSON.stringify(body) }).then((d) => d.data),
  setSwitch: (on: boolean): Promise<CashSwitch> =>
    apiFetch("/cash-in/switch", { method: "PUT", body: JSON.stringify({ on }) }).then((d) => d.data),
  addExpense: (body: { what: string; amount: number }): Promise<MyExpense> =>
    apiFetch("/cash-in/expenses", { method: "POST", body: JSON.stringify(body) }).then((d) => d.data),
  myExpenses: (): Promise<MyExpenses> => apiFetch("/cash-in/expenses").then((d) => d.data),
  updateExpense: (id: string, body: { what: string; amount: number }): Promise<MyExpense> =>
    apiFetch(`/cash-in/expenses/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(body) }).then(
      (d) => d.data,
    ),
  controlExpenses: (from?: string, to?: string): Promise<ControlExpenses> =>
    apiFetch(`/cash-in/control-expenses${qs({ from, to })}`).then((d) => d.data),
  history: (from?: string, to?: string): Promise<CashHistory> =>
    apiFetch(`/cash-in/history${qs({ from, to })}`).then((d) => d.data),
};

/** Name shown for a cashier ("none" = cash with no name written on it). */
export const cashierName = (id: string, name: string | null) =>
  name || (id === "none" ? "No name" : "Cashier");
