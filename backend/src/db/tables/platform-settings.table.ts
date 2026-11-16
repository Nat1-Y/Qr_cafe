import { pgTable, varchar, jsonb, timestamp, uuid } from "drizzle-orm/pg-core";

// Settings that belong to the whole platform, not to one business or branch,
// changed by the platform admin from the dashboard. One row per key.
//
// Today: the online payment gateways guests pay through (Chapa, EthSwitch) —
// key "payment_gateway:<id>" — and the API's public address that gateways
// call back on. Secret parts (API keys, passwords) are stored encrypted (see
// common/crypto/secret-box.ts) and are never sent back to the dashboard.
export const platformSettings = pgTable("platform_settings", {
  key: varchar("key", { length: 64 }).primaryKey(),
  value: jsonb("value").notNull(),
  // The platform admin who last changed it (no FK: entries outlive users).
  updated_by: uuid("updated_by"),
  updated_at: timestamp("updated_at").defaultNow().notNull(),
});
