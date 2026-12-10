import { BadRequestException } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../../db/drizzle";
import { systemSettings } from "../../../db/tables/system-settings.table";
import type { TransferAccounts } from "./match";
import { normalisePhone } from "./match";

// Where a café takes transfers from QR guests, per branch, in system_settings.
// The owner sets them in Settings › QR ordering. Guests see them (they pay to them).
export const TRANSFER_KEYS = {
  telebirrPhone: "transfer_telebirr_phone",
  telebirrName: "transfer_telebirr_name",
  cbeAccount: "transfer_cbe_account",
  cbeName: "transfer_cbe_name",
} as const satisfies Record<keyof TransferAccounts, string>;

const NAME_MAX = 80;

export const NO_ACCOUNTS: TransferAccounts = { telebirrPhone: "", telebirrName: "", cbeAccount: "", cbeName: "" };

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
  return Boolean(a.telebirrPhone || a.cbeAccount);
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
  for (const k of ["telebirrName", "cbeName"] as const) {
    if (raw[k] === undefined) continue;
    const v = text(raw[k]);
    if (v.length > NAME_MAX) throw new BadRequestException(`Keep the account name under ${NAME_MAX} characters.`);
    writes.push([TRANSFER_KEYS[k], v]);
  }
  return writes;
}
