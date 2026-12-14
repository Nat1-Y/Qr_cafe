import { sql } from "drizzle-orm";
import { pgTable, uuid, varchar, text, integer, jsonb, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { paymentIntents } from "./payment-intents.table";
import { tenantColumns } from "./_tenant";

// A guest paying a QR order by transfer (telebirr, or CBE mobile banking) to
// the café's own account: one row per checkout (payment_intents row with
// provider "transfer"). The guest attaches a photo of their receipt and types
// the transaction number; the number is checked against the bank's own public
// receipt (see modules/payment/transfer). The photo is kept as evidence only:
// a picture proves nothing about the money.
//
// status: photo (receipt attached, not checked yet) | verified.
// A verified (method, reference) is unique, so one bank transaction can never
// pay for two orders.
export const transferReceipts = pgTable(
  "transfer_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    intent_id: uuid("intent_id")
      .notNull()
      .references(() => paymentIntents.id, { onDelete: "cascade" }),
    // telebirr | cbe | boa | awash | dashen
    method: varchar("method", { length: 20 }),
    // The transaction number as the bank knows it, upper case (CBE tokens as given).
    reference: varchar("reference", { length: 80 }),
    status: varchar("status", { length: 20 }).default("photo").notNull(),
    photo_mime: varchar("photo_mime", { length: 40 }),
    // base64, like branch_images.
    photo_data: text("photo_data"),
    photo_bytes: integer("photo_bytes"),
    // What the bank's receipt said, once verified.
    receipt: jsonb("receipt"),
    // Recent failed checks: [{ at, method, reference, reason }].
    attempts: jsonb("attempts"),
    verified_at: timestamp("verified_at"),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("transfer_receipts_intent_idx").on(t.intent_id),
    uniqueIndex("transfer_receipts_reference_idx")
      .on(t.method, t.reference)
      .where(sql`${t.status} = 'verified'`),
  ],
);
