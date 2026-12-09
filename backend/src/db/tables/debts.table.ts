import {
  pgTable,
  uuid,
  varchar,
  text,
  numeric,
  boolean,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { tenantColumns } from "./_tenant";
import { users } from "./users.table";

// Debts (እዳ): people who take food or drinks now and pay later. The owner
// keeps a list of these people and a plain history for each one:
//   kind "debt"    — they took something worth `amount`
//   kind "payment" — they paid `amount` back
// What a person owes = sum of debts − sum of payments. Nothing else stores it,
// so it can never drift from the history.

export const debtPeople = pgTable(
  "debt_people",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    name: varchar("name", { length: 120 }).notNull(),
    phone: varchar("phone", { length: 30 }),
    note: text("note"),
    // Removed people stay so their history is kept; they leave the list.
    is_active: boolean("is_active").default(true).notNull(),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("debt_people_branch_idx").on(t.branch_id)],
);

export const debtEntries = pgTable(
  "debt_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    person_id: uuid("person_id")
      .notNull()
      .references(() => debtPeople.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 10 }).notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    note: text("note"),
    entry_date: timestamp("entry_date").defaultNow().notNull(),
    created_by: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("debt_entries_person_idx").on(t.person_id),
    index("debt_entries_branch_date_idx").on(t.branch_id, t.entry_date),
  ],
);
