import { pgTable, uuid, varchar, text, integer, jsonb, timestamp, index } from "drizzle-orm/pg-core";
import { tenantColumns } from "./_tenant";
import { branchDevices } from "./branch-devices.table";
import { users } from "./users.table";
import type { Paper } from "../../common/print/paper";

// Papers waiting for a till's printer (item requests, purchase requests, their
// history and store lists). The till the owner picked asks for its papers,
// prints them and says so.
//   waiting → printing → printed   (a failed print goes back to waiting)
export const requestPrints = pgTable(
  "request_prints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    device_id: uuid("device_id")
      .notNull()
      .references(() => branchDevices.id, { onDelete: "cascade" }),
    printer: varchar("printer", { length: 200 }).notNull(),
    paper: jsonb("paper").$type<Paper>().notNull(),
    status: varchar("status", { length: 12 }).default("waiting").notNull(),
    tries: integer("tries").default(0).notNull(),
    error: text("error"),
    // Not before this time (a little rest after a failed print).
    next_try_at: timestamp("next_try_at", { withTimezone: true }).defaultNow().notNull(),
    taken_at: timestamp("taken_at", { withTimezone: true }),
    printed_at: timestamp("printed_at", { withTimezone: true }),
    created_by: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("request_prints_device_idx").on(t.device_id, t.status),
    index("request_prints_branch_idx").on(t.branch_id, t.created_at),
  ],
);
