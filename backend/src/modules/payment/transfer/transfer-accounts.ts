import { BadRequestException } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../../db/drizzle";
import { systemSettings } from "../../../db/tables/system-settings.table";
import type { NamedAccount, TransferAccounts, TransferMethod } from "./match";
import { accountsForMethod, normalisePhone, TRANSFER_METHODS } from "./match";

// Where a café takes transfers from QR guests, per branch, in system_settings.
// The owner sets them in Settings › QR ordering. Guests see them (they pay to them).
export const TRANSFER_KEYS = {
  telebirrPhone: "transfer_telebirr_phone",
  telebirrName: "transfer_telebirr_name",
  cbeAccount: "transfer_cbe_account",
  cbeName: "transfer_cbe_name",
  boaAccount: "transfer_boa_account",
  boaName: "transfer_boa_name",
  awashAccount: "transfer_awash_account",
  awashName: "transfer_awash_name",
  dashenAccount: "transfer_dashen_account",
  dashenName: "transfer_dashen_name",
} as const;

const LIST_KEYS = {
  telebirr: "transfer_telebirr_list",
  cbe: "transfer_cbe_list",
  boa: "transfer_boa_list",
  awash: "transfer_awash_list",
  dashen: "transfer_dashen_list",
} as const satisfies Record<TransferMethod, string>;

const NAME_MAX = 80;
const MAX_PER_BANK = 8;

type AccountField = Exclude<keyof TransferAccounts, "lists">;

export const NO_ACCOUNTS: TransferAccounts = {
  telebirrPhone: "",
  telebirrName: "",
  cbeAccount: "",
  cbeName: "",
  boaAccount: "",
  boaName: "",
  awashAccount: "",
  awashName: "",
  dashenAccount: "",
  dashenName: "",
};

/** The café's first account for one way of paying ("" = not taken), and its name. */
export function accountFor(a: TransferAccounts, method: TransferMethod): { account: string; name: string } {
  const first = accountsForMethod(a, method)[0];
  return first ?? { account: "", name: "" };
}

function emptyLists(): NonNullable<TransferAccounts["lists"]> {
  return { telebirr: [], cbe: [], boa: [], awash: [], dashen: [] };
}

function withPrimary(lists: NonNullable<TransferAccounts["lists"]>): TransferAccounts {
  const first = (m: TransferMethod) => lists[m][0] ?? { account: "", name: "" };
  return {
    telebirrPhone: first("telebirr").account,
    telebirrName: first("telebirr").name,
    cbeAccount: first("cbe").account,
    cbeName: first("cbe").name,
    boaAccount: first("boa").account,
    boaName: first("boa").name,
    awashAccount: first("awash").account,
    awashName: first("awash").name,
    dashenAccount: first("dashen").account,
    dashenName: first("dashen").name,
    lists,
  };
}

function parseList(raw: string | undefined): NamedAccount[] | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return null;
    return v
      .map((row) => {
        const r = (row ?? {}) as { account?: unknown; name?: unknown };
        return { account: String(r.account ?? "").trim(), name: String(r.name ?? "").trim() };
      })
      .filter((r) => r.account);
  } catch {
    return null;
  }
}

/**
 * Whether the café takes this bank's receipts: those whose money can land in
 * one of its accounts. Each bank's own account, and Awash's and Dashen's
 * receipts also for money sent from them to the café's CBE account (see
 * matchAwash, matchDashen).
 */
export function receiptAccepted(a: TransferAccounts, method: TransferMethod): boolean {
  if (method === "awash") return accountsForMethod(a, "awash").length > 0 || accountsForMethod(a, "cbe").length > 0;
  if (method === "dashen") return accountsForMethod(a, "dashen").length > 0 || accountsForMethod(a, "cbe").length > 0;
  return accountsForMethod(a, method).length > 0;
}

export async function readTransferAccounts(branchId: string): Promise<TransferAccounts> {
  const keys = [...Object.values(TRANSFER_KEYS), ...Object.values(LIST_KEYS)];
  const rows = await db
    .select({ key: systemSettings.key, value: systemSettings.value })
    .from(systemSettings)
    .where(and(eq(systemSettings.branch_id, branchId), inArray(systemSettings.key, keys)));
  const value = (key: string) => rows.find((r) => r.key === key)?.value ?? "";
  const lists = emptyLists();
  for (const method of TRANSFER_METHODS) {
    const parsed = parseList(value(LIST_KEYS[method]));
    if (parsed) {
      lists[method] = parsed;
      continue;
    }
    const account =
      method === "telebirr"
        ? value(TRANSFER_KEYS.telebirrPhone)
        : method === "cbe"
          ? value(TRANSFER_KEYS.cbeAccount)
          : method === "boa"
            ? value(TRANSFER_KEYS.boaAccount)
            : method === "awash"
              ? value(TRANSFER_KEYS.awashAccount)
              : value(TRANSFER_KEYS.dashenAccount);
    const name =
      method === "telebirr"
        ? value(TRANSFER_KEYS.telebirrName)
        : method === "cbe"
          ? value(TRANSFER_KEYS.cbeName)
          : method === "boa"
            ? value(TRANSFER_KEYS.boaName)
            : method === "awash"
              ? value(TRANSFER_KEYS.awashName)
              : value(TRANSFER_KEYS.dashenName);
    lists[method] = account ? [{ account, name }] : [];
  }
  return withPrimary(lists);
}

export function hasTransferAccount(a: TransferAccounts): boolean {
  return TRANSFER_METHODS.some((m) => accountFor(a, m).account);
}

/** Café accounts plus one waiter's own accounts, for a verify that accepts either. */
export function mergeTransferAccounts(cafe: TransferAccounts, waiter: TransferAccounts): TransferAccounts {
  const lists = emptyLists();
  for (const method of TRANSFER_METHODS) {
    const seen = new Set<string>();
    for (const row of [...accountsForMethod(cafe, method), ...accountsForMethod(waiter, method)]) {
      const key = `${row.account}\n${row.name}`;
      if (!row.account || seen.has(key)) continue;
      seen.add(key);
      lists[method].push(row);
    }
  }
  return withPrimary(lists);
}

/** Accounts saved on a waiter (users.meta.transfer_accounts). Unknown keys are ignored. */
export function accountsFromStored(raw: unknown): TransferAccounts {
  const out: TransferAccounts = { ...NO_ACCOUNTS };
  if (!raw || typeof raw !== "object") return out;
  const src = raw as Partial<Record<AccountField, unknown>>;
  for (const k of Object.keys(NO_ACCOUNTS) as AccountField[]) {
    if (typeof src[k] === "string") out[k] = src[k];
  }
  return out;
}

/**
 * Apply the same checks as the café's Settings › QR ordering form, then merge
 * into the accounts already saved. Only fields that were sent change; "" clears one.
 */
export function applyTransferAccountBody(current: TransferAccounts, body: Record<string, unknown>): TransferAccounts {
  const next = { ...current };
  const byKey = Object.fromEntries(
    (Object.entries(TRANSFER_KEYS) as Array<[AccountField, string]>).map(([field, key]) => [key, field]),
  );
  for (const [key, value] of transferAccountWrites(body)) {
    const field = byKey[key] as AccountField | undefined;
    if (field) next[field] = value;
  }
  return next;
}

/**
 * The owner's changes, checked: [settings key, value] pairs to save. Only
 * fields that were sent; "" clears one.
 */
export function transferAccountWrites(body: Record<string, unknown>): Array<[string, string]> {
  const raw = (body.transferAccounts ?? null) as Partial<Record<keyof TransferAccounts, unknown>> | null;
  if (!raw || typeof raw !== "object") return [];
  const writes: Array<[string, string]> = [];
  const text = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

  if (raw.telebirrPhone !== undefined) {
    const v = text(raw.telebirrPhone);
    if (v) {
      const n = normalisePhone(v);
      if (!/^251[79]\d{8}$/.test(n)) throw new BadRequestException("Enter the telebirr number like 0911 23 45 67.");
      writes.push([TRANSFER_KEYS.telebirrPhone, `0${n.slice(3)}`]);
    } else writes.push([TRANSFER_KEYS.telebirrPhone, ""]);
  }
  if (raw.cbeAccount !== undefined) {
    const v = text(raw.cbeAccount).replace(/[\s-]/g, "");
    if (v && !/^\d{10,16}$/.test(v)) throw new BadRequestException("Enter the CBE account number, digits only (like 1000123456789).");
    writes.push([TRANSFER_KEYS.cbeAccount, v]);
  }
  if (raw.boaAccount !== undefined) {
    const v = text(raw.boaAccount).replace(/[\s-]/g, "");
    if (v && !/^\d{6,16}$/.test(v)) throw new BadRequestException("Enter the Bank of Abyssinia account number, digits only.");
    writes.push([TRANSFER_KEYS.boaAccount, v]);
  }
  if (raw.awashAccount !== undefined) {
    const v = text(raw.awashAccount).replace(/[\s-]/g, "");
    if (v && !/^\d{10,16}$/.test(v)) throw new BadRequestException("Enter the Awash Bank account number, digits only (like 01320123458800).");
    writes.push([TRANSFER_KEYS.awashAccount, v]);
  }
  if (raw.dashenAccount !== undefined) {
    const v = text(raw.dashenAccount).replace(/[\s-]/g, "");
    if (v && !/^\d{10,16}$/.test(v)) throw new BadRequestException("Enter the Dashen Bank account number, digits only (like 5173123456011).");
    writes.push([TRANSFER_KEYS.dashenAccount, v]);
  }
  for (const k of ["telebirrName", "cbeName", "boaName", "awashName", "dashenName"] as const) {
    if (raw[k] === undefined) continue;
    const v = text(raw[k]);
    if (v.length > NAME_MAX) throw new BadRequestException(`Keep the account name under ${NAME_MAX} characters.`);
    writes.push([TRANSFER_KEYS[k], v]);
  }
  return writes;
}

function cleanAccount(method: TransferMethod, raw: unknown): string {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  if (method === "telebirr") {
    const n = normalisePhone(text);
    if (!/^251[79]\d{8}$/.test(n)) throw new BadRequestException("Enter the telebirr number like 0911 23 45 67.");
    return `0${n.slice(3)}`;
  }
  const digits = text.replace(/[\s-]/g, "");
  if (method === "cbe" && !/^\d{10,16}$/.test(digits)) {
    throw new BadRequestException("Enter the CBE account number, digits only (like 1000123456789).");
  }
  if (method === "boa" && !/^\d{6,16}$/.test(digits)) {
    throw new BadRequestException("Enter the Bank of Abyssinia account number, digits only.");
  }
  if (method === "awash" && !/^\d{10,16}$/.test(digits)) {
    throw new BadRequestException("Enter the Awash Bank account number, digits only (like 01320123458800).");
  }
  if (method === "dashen" && !/^\d{10,16}$/.test(digits)) {
    throw new BadRequestException("Enter the Dashen Bank account number, digits only (like 5173123456011).");
  }
  return digits;
}

function cleanName(raw: unknown): string {
  const v = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (v.length > NAME_MAX) throw new BadRequestException(`Keep the account name under ${NAME_MAX} characters.`);
  return v;
}

function cleanList(method: TransferMethod, raw: unknown): NamedAccount[] {
  if (!Array.isArray(raw)) throw new BadRequestException("Send the café's accounts as a list.");
  if (raw.length > MAX_PER_BANK) throw new BadRequestException(`Keep at most ${MAX_PER_BANK} accounts for one bank.`);
  const out: NamedAccount[] = [];
  const seen = new Set<string>();
  for (const row of raw) {
    const r = (row ?? {}) as { account?: unknown; name?: unknown };
    const account = cleanAccount(method, r.account);
    if (!account) continue;
    if (seen.has(account)) throw new BadRequestException("That account is already on the list.");
    seen.add(account);
    out.push({ account, name: cleanName(r.name) });
  }
  return out;
}

/**
 * The owner's full lists of accounts, one list per bank. Also writes the first
 * of each list into the old single-account keys.
 */
export function transferAccountListWrites(body: Record<string, unknown>): Array<[string, string]> {
  const raw = (body.transferAccounts ?? null) as { lists?: Partial<Record<TransferMethod, unknown>> } | null;
  if (!raw || typeof raw !== "object" || !raw.lists || typeof raw.lists !== "object") return [];
  const writes: Array<[string, string]> = [];
  const firstKey: Record<TransferMethod, [string, string]> = {
    telebirr: [TRANSFER_KEYS.telebirrPhone, TRANSFER_KEYS.telebirrName],
    cbe: [TRANSFER_KEYS.cbeAccount, TRANSFER_KEYS.cbeName],
    boa: [TRANSFER_KEYS.boaAccount, TRANSFER_KEYS.boaName],
    awash: [TRANSFER_KEYS.awashAccount, TRANSFER_KEYS.awashName],
    dashen: [TRANSFER_KEYS.dashenAccount, TRANSFER_KEYS.dashenName],
  };
  for (const method of TRANSFER_METHODS) {
    if (raw.lists[method] === undefined) continue;
    const list = cleanList(method, raw.lists[method]);
    writes.push([LIST_KEYS[method], JSON.stringify(list)]);
    writes.push([firstKey[method][0], list[0]?.account ?? ""]);
    writes.push([firstKey[method][1], list[0]?.name ?? ""]);
  }
  return writes;
}
