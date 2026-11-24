import {
  pgTable,
  uuid,
  varchar,
  boolean,
  timestamp,
  jsonb,
  text,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { businesses } from "./businesses.table";
import { branches } from "./branches.table";
import { users } from "./users.table";

// Telegram alerts for owners, managers and staff groups (see
// modules/telegram). One row per Telegram chat that gets alerts:
//
//   kind "person"        — one person's private chat with the bot. Tied to
//                          their account (user_id). An owner's link has no
//                          branch (null = every branch of the business).
//   kind "staff_group"   — a café's staff group: new QR orders, call-waiter…
//   kind "kitchen_group" — a kitchen or bar group: what to make, as a backup
//                          for the printer. `alerts.sections` picks which
//                          menu sections (main categories) it gets.
//
// `alerts` holds the on/off choice for each kind of message (see
// modules/telegram/telegram-alerts.ts); a missing key means "the default".
export const telegramLinks = pgTable(
  "telegram_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    business_id: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id").references(() => branches.id, { onDelete: "cascade" }),
    user_id: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 20 }).notNull(),
    // Telegram chat ids are 64-bit numbers; kept as text so none is rounded.
    chat_id: varchar("chat_id", { length: 32 }).notNull(),
    chat_type: varchar("chat_type", { length: 20 }),
    // Group title, or the person's name on Telegram.
    chat_title: varchar("chat_title", { length: 200 }),
    language: varchar("language", { length: 5 }).default("en").notNull(),
    alerts: jsonb("alerts").default({}).notNull(),
    is_active: boolean("is_active").default(true).notNull(),
    // Why it stopped (the bot was blocked or removed from the group).
    last_error: text("last_error"),
    linked_by: uuid("linked_by"),
    last_sent_at: timestamp("last_sent_at"),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("telegram_links_business_idx").on(t.business_id),
    index("telegram_links_chat_idx").on(t.chat_id),
    uniqueIndex("telegram_links_person_idx").on(t.user_id),
  ],
);

// One-time codes behind the "Connect Telegram" links (t.me/<bot>?start=CODE).
// Only the code's sha256 is stored; codes expire after an hour and work once.
export const telegramLinkCodes = pgTable(
  "telegram_link_codes",
  {
    code_hash: varchar("code_hash", { length: 64 }).primaryKey(),
    business_id: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    branch_id: uuid("branch_id").references(() => branches.id, { onDelete: "cascade" }),
    user_id: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 20 }).notNull(),
    created_by: uuid("created_by"),
    expires_at: timestamp("expires_at").notNull(),
    used_at: timestamp("used_at"),
    created_at: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("telegram_link_codes_expires_idx").on(t.expires_at)],
);

// Which alerts were already sent, so each one goes out once — across
// restarts, repeated till syncs and more than one server. Rows older than
// a few weeks are deleted.
export const telegramSent = pgTable(
  "telegram_sent",
  {
    key: varchar("key", { length: 200 }).primaryKey(),
    business_id: uuid("business_id"),
    branch_id: uuid("branch_id"),
    created_at: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("telegram_sent_created_idx").on(t.created_at)],
);
