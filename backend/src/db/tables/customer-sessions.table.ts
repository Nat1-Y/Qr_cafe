import { pgTable, uuid, varchar, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { diningTables } from "./dining-tables.table";
import { tenantColumns } from "./_tenant";

// One row per guest visit ("a phone that scanned the café's QR code"). No
// account behind it — the browser keeps the raw token, we keep only its hash.
// Lets a guest see and add to *their own* orders after a reload, and gives the
// rate limiter a key. The guest picks their table in the app; table_id is the
// last table they ordered from (null until their first order).
export const customerSessions = pgTable(
  "customer_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    table_id: uuid("table_id").references(() => diningTables.id, { onDelete: "set null" }),
    token_hash: varchar("token_hash", { length: 64 }).notNull(),
    user_agent_hash: varchar("user_agent_hash", { length: 64 }),
    created_at: timestamp("created_at").defaultNow().notNull(),
    last_seen_at: timestamp("last_seen_at").defaultNow().notNull(),
    expires_at: timestamp("expires_at").notNull(),
  },
  (t) => [
    uniqueIndex("customer_sessions_token_hash_idx").on(t.token_hash),
    index("customer_sessions_branch_table_idx").on(t.branch_id, t.table_id),
  ],
);
