import { pgTable, uuid, varchar, numeric, jsonb, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";
import { tenantColumns } from "./_tenant";
import { users } from "./users.table";

// The owner's bulk receipt check (Daily work › Check receipts): every bank
// transfer receipt the owner has checked and found good. One row per bank
// transaction per business (unique), so the same receipt sent again, in the
// same batch or weeks later, is reported as a duplicate. Failed checks are
// not kept: the owner can try them again.
export const receiptChecks = pgTable(
  "receipt_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    // telebirr | cbe | boa | awash | dashen
    method: varchar("method", { length: 20 }).notNull(),
    // The transaction number as the bank knows it, upper case (as transfer_receipts).
    reference: varchar("reference", { length: 80 }).notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    paid_at: timestamp("paid_at", { withTimezone: true }).notNull(),
    payer: varchar("payer", { length: 200 }),
    // The screenshot's file name, to find it again.
    file_name: varchar("file_name", { length: 200 }),
    // What the bank's receipt said.
    receipt: jsonb("receipt"),
    checked_by: uuid("checked_by").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("receipt_checks_reference_idx").on(t.business_id, t.method, t.reference),
    index("receipt_checks_branch_created_idx").on(t.branch_id, t.created_at),
  ],
);
