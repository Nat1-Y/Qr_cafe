// Plain data passed from the database queries to the message text.

export type Lang = "en" | "am";
export const LANGS: Lang[] = ["en", "am"];

export function asLang(v: unknown): Lang {
  return v === "am" ? "am" : "en";
}

/** Where an order is: a table, takeaway, or no table (turned into words per language). */
export interface Place {
  table: number | null;
  noTable: boolean;
}

export interface SalesSummary {
  branchName: string;
  /** Not cancelled. */
  orders: number;
  cancelledOrders: number;
  cancelledAmount: number;
  /** Paid, not cancelled. */
  paidOrders: number;
  paidAmount: number;
  unpaidOrders: number;
  unpaidAmount: number;
  byMethod: Array<{ method: string; amount: number; count: number }>;
  topItems: Array<{ name: string; quantity: number }>;
  bestWaiter: { name: string; amount: number; orders: number } | null;
  expenses: number;
}

export interface PeriodLabel {
  /** "Today so far", "Daily report", … already in the reader's language. */
  title: string;
  /** "Tue, 24 Nov 2026" or "17 Nov – 23 Nov". */
  when: string;
}

export interface WeeklySummary {
  branchName: string;
  when: string;
  thisWeek: { amount: number; orders: number };
  lastWeek: { amount: number; orders: number };
  bestDay: { label: string; amount: number } | null;
  bestWaiter: { name: string; amount: number } | null;
  expenses: number;
}

export interface LowStockItem {
  name: string;
  quantity: number;
  min: number;
  unit: string;
}

export interface OrderLine {
  name: string;
  quantity: number;
  note?: string | null;
}

export interface OrderAlert {
  orderNumber: number | null;
  place: Place;
  total: number;
  lines: OrderLine[];
  waiterName: string | null;
  paidOnline: string | null;
  note?: string | null;
}

export interface VoidAlert {
  branchName: string;
  orderNumber: number | null;
  place: Place;
  amount: number;
  by: string | null;
  wasPaid: boolean;
}

export interface OpenOrder {
  orderNumber: number | null;
  place: Place;
  amount: number;
  minutes: number;
  waiterName: string | null;
}
