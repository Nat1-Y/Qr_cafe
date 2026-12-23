// What Telegram can send, who may get each message, and the per-branch limits
// the owner sets. Shared by the owner's API, the sender and the dashboard
// (the dashboard reads ALERTS from GET /telegram, so labels live here once).

import type { Resource } from "../../common/permissions/permissions.constants";

export type LinkKind = "person" | "staff_group" | "kitchen_group";
export const LINK_KINDS: LinkKind[] = ["person", "staff_group", "kitchen_group"];

export type AlertId =
  | "daily_report"
  | "weekly_report"
  | "voids"
  | "low_stock"
  | "expenses"
  | "devices"
  | "approvals"
  | "new_qr_order"
  | "assist"
  | "late_orders"
  | "kitchen_tickets"
  | "buying"
  | "housekeeping"
  | "transfer_check"
  | "profit"
  | "debts"
  | "order_log";

export interface AlertDef {
  id: AlertId;
  label: string;
  description: string;
  /** Which chats can get it, and whether it starts on. */
  kinds: Partial<Record<LinkKind, boolean>>;
  /** A person needs to be able to see this part of the dashboard. */
  resource?: Resource;
  /** Only the owner (approvals change data). */
  ownerOnly?: boolean;
}

export const ALERTS: AlertDef[] = [
  {
    id: "daily_report",
    label: "Daily sales report",
    description: "At closing time: orders, money in, how people paid and the top items.",
    kinds: { person: true },
    resource: "reports",
  },
  {
    id: "weekly_report",
    label: "Weekly summary",
    description: "Every Monday morning: last week compared with the week before.",
    kinds: { person: true },
    resource: "reports",
  },
  {
    id: "voids",
    label: "Cancelled orders",
    description: "When an order is cancelled for more than your limit, or one person cancels many in a day.",
    kinds: { person: true },
    resource: "reports",
  },
  {
    id: "low_stock",
    label: "Low stock",
    description: "When an item goes below its warning level.",
    kinds: { person: true },
    resource: "inventory",
  },
  {
    id: "expenses",
    label: "New expenses",
    description: "When someone records an expense above your limit.",
    kinds: { person: true },
    resource: "expenses",
  },
  {
    id: "devices",
    label: "Till offline",
    description: "When a till stops reaching the server during opening hours, and when it is back.",
    kinds: { person: true },
    resource: "devices",
  },
  {
    id: "approvals",
    label: "Requests to approve",
    description: "A till asks to clear its data. Approve or reject from Telegram.",
    kinds: { person: true },
    ownerOnly: true,
  },
  {
    id: "new_qr_order",
    label: "New QR orders",
    description: "A guest ordered from their phone.",
    kinds: { staff_group: true, person: false },
    resource: "orders",
  },
  {
    id: "assist",
    label: "Call waiter and bill requests",
    description: "A guest pressed “Call waiter” or “Ask for the bill”.",
    kinds: { staff_group: true, person: false },
    resource: "orders",
  },
  {
    id: "late_orders",
    label: "Orders waiting too long",
    description: "An order is still not served after your limit. Only useful if staff mark orders as served.",
    kinds: { staff_group: false, person: false },
    resource: "orders",
  },
  {
    id: "buying",
    label: "Buying",
    description: "A buying request or buy order waits for your OK, your own request was decided, or goods are late from a supplier.",
    kinds: { person: true },
    resource: "procurement",
  },
  {
    id: "housekeeping",
    label: "Cleaning not done",
    description: "At your check time: the cleaning jobs nobody marked as done today (and this week, on Sunday).",
    kinds: { person: true, staff_group: false },
    resource: "housekeeping",
  },
  {
    id: "transfer_check",
    label: "Transfer payment problems",
    description: "A guest tried to pay by telebirr or CBE and we could not check it. Go and help them.",
    kinds: { staff_group: true, person: false },
    resource: "payments",
  },
  {
    id: "profit",
    label: "Daily profit",
    description: "At report time: today's profit after expense percents and expenses. Marked when it is below your target.",
    kinds: { person: true },
    ownerOnly: true,
  },
  {
    id: "debts",
    label: "Debts",
    description: "Once a day: people who have owed money for 30 days, or who owe more than your limit.",
    kinds: { person: true },
    ownerOnly: true,
  },
  {
    id: "order_log",
    label: "Every order (record)",
    description:
      "Each order the moment it comes in: table, waiter, items and total. It stays here even if the order is later cancelled or deleted.",
    kinds: { person: true },
    ownerOnly: true,
  },
  {
    id: "kitchen_tickets",
    label: "What to make",
    description: "New orders and added items for this group's sections, as a backup for the printer.",
    kinds: { kitchen_group: true },
  },
];

export const ALERT_BY_ID = new Map(ALERTS.map((a) => [a.id, a]));

export function alertsForKind(kind: LinkKind): AlertDef[] {
  return ALERTS.filter((a) => a.kinds[kind] !== undefined);
}

/** The link's saved choice, or the alert's default for that kind of chat. */
export function alertOn(kind: LinkKind, saved: Record<string, unknown> | null | undefined, id: AlertId): boolean {
  const def = ALERT_BY_ID.get(id);
  if (!def || def.kinds[kind] === undefined) return false;
  const v = (saved ?? {})[id];
  return typeof v === "boolean" ? v : !!def.kinds[kind];
}

/** Every alert's on/off state for a link (for the dashboard). */
export function alertStates(kind: LinkKind, saved: Record<string, unknown> | null | undefined) {
  return Object.fromEntries(alertsForKind(kind).map((a) => [a.id, alertOn(kind, saved, a.id)]));
}

/** Menu sections (main category slugs) a kitchen group gets; empty = all. */
export function kitchenSections(saved: Record<string, unknown> | null | undefined): string[] {
  const v = (saved ?? {}).sections;
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && !!s) : [];
}

// ── Per-branch limits ───────────────────────────────────────────────────────
// One system_settings key each; unset = the default.

export interface TelegramBranchSettings {
  /** Branch-local "HH:MM" the daily report is sent. */
  reportTime: string;
  /** Opening hours: till-offline and late-order alerts only inside them. */
  openFrom: string;
  openUntil: string;
  /** Cancelled orders at or above this (ETB). 0 = every one. */
  voidMinAmount: number;
  /** One person cancelling this many orders in a day. 0 = off. */
  voidManyCount: number;
  /** Expenses at or above this (ETB). 0 = every one. */
  expenseMinAmount: number;
  /** An order still not served after this many minutes is late. */
  lateOrderMinutes: number;
  /** A till quiet for this many minutes is offline. */
  deviceOfflineMinutes: number;
  /** Branch-local "HH:MM" to check the cleaning list. */
  housekeepingTime: string;
  /** Profit margin (%) below this is marked as low. 0 = only a loss. */
  profitMinMargin: number;
  /** A person owing more than this (ETB) is reported. 0 = off. */
  debtMaxAmount: number;
}

export const SETTING_KEYS: Record<keyof TelegramBranchSettings, string> = {
  reportTime: "telegram_report_time",
  openFrom: "telegram_open_from",
  openUntil: "telegram_open_until",
  voidMinAmount: "telegram_void_min_amount",
  voidManyCount: "telegram_void_many_count",
  expenseMinAmount: "telegram_expense_min_amount",
  lateOrderMinutes: "telegram_late_order_minutes",
  deviceOfflineMinutes: "telegram_device_offline_minutes",
  housekeepingTime: "telegram_housekeeping_time",
  profitMinMargin: "telegram_profit_min_margin",
  debtMaxAmount: "telegram_debt_max_amount",
};

export const SETTING_DEFAULTS: TelegramBranchSettings = {
  reportTime: "22:00",
  openFrom: "06:00",
  openUntil: "23:00",
  voidMinAmount: 500,
  voidManyCount: 3,
  expenseMinAmount: 1000,
  lateOrderMinutes: 20,
  deviceOfflineMinutes: 30,
  housekeepingTime: "21:00",
  profitMinMargin: 10,
  debtMaxAmount: 0,
};

const NUMBER_LIMITS: Partial<Record<keyof TelegramBranchSettings, [number, number]>> = {
  voidMinAmount: [0, 10_000_000],
  voidManyCount: [0, 100],
  expenseMinAmount: [0, 100_000_000],
  lateOrderMinutes: [5, 240],
  deviceOfflineMinutes: [10, 720],
  profitMinMargin: [0, 100],
  debtMaxAmount: [0, 100_000_000],
};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isHhMm(v: unknown): v is string {
  return typeof v === "string" && HHMM.test(v);
}

/** Read saved key/value rows into settings (bad values fall back to defaults). */
export function parseBranchSettings(rows: Array<{ key: string; value: string }>): TelegramBranchSettings {
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const out = { ...SETTING_DEFAULTS };
  for (const [field, key] of Object.entries(SETTING_KEYS) as Array<[keyof TelegramBranchSettings, string]>) {
    const raw = byKey.get(key);
    if (raw == null) continue;
    if (typeof SETTING_DEFAULTS[field] === "string") {
      if (isHhMm(raw)) (out as Record<string, unknown>)[field] = raw;
    } else {
      const n = Number(raw);
      const [min, max] = NUMBER_LIMITS[field] ?? [0, Number.MAX_SAFE_INTEGER];
      if (Number.isFinite(n) && n >= min && n <= max) (out as Record<string, unknown>)[field] = Math.round(n);
    }
  }
  return out;
}

/**
 * Check an owner's changes. Returns the key/value rows to save, or throws a
 * plain message for the first bad value.
 */
export function validateBranchSettings(body: Record<string, unknown>): Array<[string, string]> {
  const writes: Array<[string, string]> = [];
  for (const [field, key] of Object.entries(SETTING_KEYS) as Array<[keyof TelegramBranchSettings, string]>) {
    const v = body[field];
    if (v === undefined) continue;
    if (typeof SETTING_DEFAULTS[field] === "string") {
      if (!isHhMm(v)) throw new Error("Enter a time like 22:00.");
      writes.push([key, v]);
    } else {
      const n = typeof v === "number" ? v : Number(v);
      const [min, max] = NUMBER_LIMITS[field] ?? [0, Number.MAX_SAFE_INTEGER];
      if (!Number.isFinite(n) || n < min || n > max) {
        throw new Error(`Choose a number from ${min} to ${max.toLocaleString("en-US")}.`);
      }
      writes.push([key, String(Math.round(n))]);
    }
  }
  return writes;
}

/** Minutes since midnight for "HH:MM". */
export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Is a branch-local time (minutes since midnight) inside opening hours? Handles closing after midnight. */
export function isOpenAt(settings: Pick<TelegramBranchSettings, "openFrom" | "openUntil">, minuteOfDay: number): boolean {
  const from = minutesOf(settings.openFrom);
  const until = minutesOf(settings.openUntil);
  if (from === until) return true; // open all day
  return from < until ? minuteOfDay >= from && minuteOfDay < until : minuteOfDay >= from || minuteOfDay < until;
}
