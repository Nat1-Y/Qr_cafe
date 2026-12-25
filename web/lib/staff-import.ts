// Parsing + validation for the bulk staff importer (CSV / JSON).
// Pure functions — no React/DOM deps.

import { AliasMap, str, tabularToRawRows, toBool } from "./bulk-import";

export const STAFF_ROLES = [
  "admin",
  "fb_manager",
  "finance",
  "cashier",
  "tablet",
  "cafe_waiter",
  "host",
  "storekeeper",
  "accountant",
  "supervisor",
  "housekeeping",
  "buyer",
  "purchaser",
  "control_person",
] as const;

export interface ParsedStaffRow {
  rowNumber: number;
  full_name: string;
  username: string;
  role: string;
  phone: string;
  password: string;
  pin: string;
  is_active: boolean;
  errors: string[];
  warnings: string[];
}

type RawRow = {
  full_name?: unknown;
  username?: unknown;
  role?: unknown;
  phone?: unknown;
  password?: unknown;
  pin?: unknown;
  is_active?: unknown;
};

const COLUMN_ALIASES: AliasMap = {
  full_name: ["full_name", "name", "fullname", "employee", "staff_name"],
  username: ["username", "user", "login", "user_name"],
  role: ["role", "position", "job"],
  phone: ["phone", "mobile", "tel", "contact"],
  password: ["password", "pass", "pwd"],
  pin: ["pin", "pin_code", "login_pin"],
  is_active: ["is_active", "active", "status", "enabled"],
};

const TEMPLATE_HEADERS = [
  "full_name",
  "username",
  "role",
  "phone",
  "password",
  "pin",
  "is_active",
] as const;

export const CSV_TEMPLATE = [
  TEMPLATE_HEADERS.join(","),
  `Sara Tesfaye,sara,cashier,0911000000,,1234,true`,
  `Abel Kebede,abel,tablet,0911222333,changeme,,true`,
].join("\n");

export const JSON_TEMPLATE = JSON.stringify(
  [
    {
      full_name: "Sara Tesfaye",
      username: "sara",
      role: "cashier",
      phone: "0911000000",
      pin: "1234",
      is_active: true,
    },
    {
      full_name: "Abel Kebede",
      username: "abel",
      role: "tablet",
      phone: "0911222333",
      password: "changeme",
      is_active: true,
    },
  ],
  null,
  2,
);

// Names people write in a file for a role, and the real role they mean.
// The waiter app and the till look for "cafe_waiter" only, so a waiter saved
// as "waiter" or "Waiter" would never show up on the phones.
const ROLE_WORDS: Record<string, (typeof STAFF_ROLES)[number]> = {
  waiter: "cafe_waiter",
  waitress: "cafe_waiter",
  server: "cafe_waiter",
  "አስተናጋጅ": "cafe_waiter",
  cafe_cashier: "cashier",
  "ገንዘብ_ተቀባይ": "cashier",
  kitchen: "tablet",
  kitchen_staff: "tablet",
  cook: "tablet",
  chef: "tablet",
  barista: "tablet",
  "ታብሌት": "tablet",
  "ወጥ_ቤት": "tablet",
  manager: "admin",
  "ሱፐርቫይዘር": "supervisor",
  housekeeper: "housekeeping",
  cleaner: "housekeeping",
  store_keeper: "storekeeper",
  "ስቶር": "storekeeper",
  "ባሪስታ": "tablet",
};

/** The real role for what the file says ("Waiter" → "cafe_waiter"). */
export const staffRoleFromFile = (value: unknown): string => {
  const word = str(value).toLowerCase().replace(/[\s-]+/g, "_");
  if (!word) return "cashier";
  return ROLE_WORDS[word] ?? word;
};

export interface StaffValidationContext {
  /** Lowercased usernames that already exist, to flag duplicates/updates. */
  existingUsernames: Set<string>;
}

const splitName = (full: string): { first: string; last: string } => {
  const parts = full.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
};

const normalizeRow = (
  raw: RawRow,
  rowNumber: number,
  ctx: StaffValidationContext,
  seenUsernames: Set<string>,
): ParsedStaffRow => {
  const errors: string[] = [];
  const warnings: string[] = [];

  const full_name = str(raw.full_name);
  if (!full_name) errors.push("Enter a full name");

  const username = str(raw.username);
  if (!username) errors.push("Enter a username");

  const role = staffRoleFromFile(raw.role);
  if (!STAFF_ROLES.includes(role as (typeof STAFF_ROLES)[number])) {
    warnings.push(`Role "${role}" is not one we know. It will be saved as it is.`);
  }

  const pin = str(raw.pin);
  if (pin && !/^\d{4}$/.test(pin)) {
    errors.push("PIN must be 4 numbers");
  }

  const password = str(raw.password);
  if (!password && !pin) {
    warnings.push("No password or PIN. This person can't sign in until you set one.");
  }

  const lowerUser = username.toLowerCase();
  if (lowerUser) {
    if (seenUsernames.has(lowerUser)) {
      errors.push("This username is in the file twice");
    } else if (ctx.existingUsernames.has(lowerUser)) {
      warnings.push("This username already exists. The account will be updated.");
    }
    seenUsernames.add(lowerUser);
  }

  return {
    rowNumber,
    full_name,
    username,
    role,
    phone: str(raw.phone),
    password,
    pin,
    is_active: toBool(raw.is_active, true),
    errors,
    warnings,
  };
};

export interface ParseResult {
  rows: ParsedStaffRow[];
  fatalError?: string;
}

export const parseStaffFile = (
  text: string,
  format: "csv" | "json",
  ctx: StaffValidationContext,
): ParseResult => {
  let rawRows: RawRow[];
  try {
    rawRows = tabularToRawRows<RawRow>(text, format, COLUMN_ALIASES, [
      "users",
      "staff",
    ]);
  } catch (e) {
    return {
      rows: [],
      fatalError: e instanceof Error ? e.message : "We couldn't read this file. Start from the example file.",
    };
  }

  if (rawRows.length === 0) {
    return { rows: [], fatalError: "The file has no people in it." };
  }

  const seenUsernames = new Set<string>();
  const rows = rawRows.map((raw, idx) =>
    normalizeRow(raw, idx + 1, ctx, seenUsernames),
  );
  return { rows };
};

/** Convert a validated row into the payload shape expected by /users/sync. */
export const rowToStaffPayload = (row: ParsedStaffRow) => {
  const { first, last } = splitName(row.full_name);
  return {
    username: row.username,
    name: row.full_name,
    first_name: first || null,
    last_name: last || null,
    role: row.role,
    phone: row.phone || null,
    is_active: row.is_active,
    ...(row.password ? { password: row.password } : {}),
    ...(row.pin ? { pin: row.pin } : {}),
  };
};
