import { BadRequestException } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../../db/drizzle";
import { systemSettings } from "../../../db/tables/system-settings.table";
import type { TransferAccounts, TransferMethod } from "./match";
import { normalisePhone, TRANSFER_METHODS } from "./match";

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
} as const satisfies Record<keyof TransferAccounts, string>;

const NAME_MAX = 80;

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

/** The café's account for one way of paying ("" = not taken), and its name. */
export function accountFor(a: TransferAccounts, method: TransferMethod): { account: string; name: string } {
  if (method === "telebirr") return { account: a.telebirrPhone, name: a.telebirrName };
  if (method === "cbe") return { account: a.cbeAccount, name: a.cbeName };
  if (method === "awash") return { account: a.awashAccount, name: a.awashName };
  if (method === "dashen") return { account: a.dashenAccount, name: a.dashenName };
  return { account: a.boaAccount, name: a.boaName };
}

/**
 * Whether the café takes this bank's receipts: those whose money can land in
 * one of its accounts. Each bank's own account, and Awash's and Dashen's
 * receipts also for money sent from them to the café's CBE account (see
 * matchAwash, matchDashen).
 */
export function receiptAccepted(a: TransferAccounts, method: TransferMethod): boolean {
  if (method === "awash") return Boolean(a.awashAccount || a.cbeAccount);
  if (method === "dashen") return Boolean(a.dashenAccount || a.cbeAccount);
  return Boolean(accountFor(a, method).account);
}

export async function readTransferAccounts(branchId: string): Promise<TransferAccounts> {
  const rows = await db
    .select({ key: systemSettings.key, value: systemSettings.value })
    .from(systemSettings)
    .where(and(eq(systemSettings.branch_id, branchId), inArray(systemSettings.key, Object.values(TRANSFER_KEYS))));
  const out: TransferAccounts = { ...NO_ACCOUNTS };
  for (const k of Object.keys(TRANSFER_KEYS) as Array<keyof TransferAccounts>) {
    out[k] = rows.find((r) => r.key === TRANSFER_KEYS[k])?.value ?? "";
  }
  return out;
}

export function hasTransferAccount(a: TransferAccounts): boolean {
  return TRANSFER_METHODS.some((m) => accountFor(a, m).account);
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
