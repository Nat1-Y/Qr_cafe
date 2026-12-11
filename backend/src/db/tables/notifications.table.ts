import { pgTable, uuid, varchar, text, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { businesses } from "./businesses.table";
import { branches } from "./branches.table";
import { users } from "./users.table";

// In-app alerts: one row per person who should see it (the bell in the web
// app). `key` makes an alert reach each person once only, even when the
// watcher looks at the same event again.
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    business_id: uuid("business_id").references(() => businesses.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id").references(() => branches.id, { onDelete: "cascade" }),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // buying · housekeeping · transfer · profit · debts · fine
    kind: varchar("kind", { length: 30 }).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    body: text("body"),
    // A web path to open ("/dashboard/buying/requests/…").
    link: varchar("link", { length: 300 }),
    key: varchar("key", { length: 200 }).notNull(),
    created_at: timestamp("created_at").defaultNow().notNull(),
    read_at: timestamp("read_at"),
  },
  (t) => [
    uniqueIndex("notifications_user_key_idx").on(t.user_id, t.key),
    index("notifications_user_created_idx").on(t.user_id, t.created_at),
  ],
);
