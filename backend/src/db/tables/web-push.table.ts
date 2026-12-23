import { pgTable, uuid, varchar, text, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "./users.table";

// Phones and computers that show alerts while the web app is closed (Web
// Push). `endpoint` is the private address the phone maker's push service
// gave the browser. Normally a browser belongs to whoever turned alerts on
// last, so a shared phone never shows the person before. A tablet that keeps
// several people of one business (each in their own app icon) has one row per
// person for the same address.
export const webPushDevices = pgTable(
  "web_push_devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: varchar("p256dh", { length: 200 }).notNull(),
    auth: varchar("auth", { length: 100 }).notNull(),
    // am · en
    language: varchar("language", { length: 5 }).default("am").notNull(),
    // Which part of the web app it was turned on in: dashboard · cashier · waiter
    app: varchar("app", { length: 20 }).default("dashboard").notNull(),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("web_push_devices_endpoint_user_idx").on(t.endpoint, t.user_id), index("web_push_devices_user_idx").on(t.user_id)],
);
