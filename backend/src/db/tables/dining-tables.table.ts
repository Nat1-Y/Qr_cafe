import {
  pgTable,
  uuid,
  integer,
  varchar,
  boolean,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { tenantColumns } from "./_tenant";
import { users } from "./users.table";
import { generateQrToken } from "../../common/qr/qr-token";

export const diningTables = pgTable(
  "dining_tables",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    table_number: integer("table_number").notNull(),
    status: varchar("status", { length: 50 }).default("available").notNull(),
    // Legacy: before the café-wide QR code (branches.qr_token) each table had
    // its own card. Old cards still work — /t/<token> sends the guest to the
    // café's ordering page with this table already picked. Rotating the café
    // code rotates these too. The SQL default (two random UUIDs, 244 random
    // bits) covers rows inserted outside Drizzle; app inserts use generateQrToken().
    qr_token: varchar("qr_token", { length: 64 })
      .notNull()
      .default(sql`replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')`)
      .$defaultFn(generateQrToken),
    // Shown in the guest app's "Which table are you at?" list.
    qr_enabled: boolean("qr_enabled").default(true).notNull(),
    qr_rotated_at: timestamp("qr_rotated_at"),
    // Optional guest-facing name, e.g. "Terrace 4". Falls back to the number.
    label: varchar("label", { length: 80 }),
    // The waiter responsible for this table. QR orders from the table are
    // attributed to them (shown on tickets, alerts and their own order list).
    assigned_waiter_id: uuid("assigned_waiter_id").references(() => users.id, {
      onDelete: "set null",
    }),
    created_at: timestamp("created_at").defaultNow(),
    updated_at: timestamp("updated_at").defaultNow(),
  },
  (table) => ({
    tableNumberIdx: index("dining_tables_table_number_idx").on(table.table_number),
    statusIdx: index("dining_tables_status_idx").on(table.status),
    qrTokenIdx: uniqueIndex("dining_tables_qr_token_idx").on(table.qr_token),
  }),
);
