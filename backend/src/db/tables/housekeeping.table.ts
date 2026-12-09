import { pgTable, uuid, varchar, text, integer, timestamp, index } from "drizzle-orm/pg-core";
import { tenantColumns } from "./_tenant";
import { users } from "./users.table";

// Housekeeping: the cafe's cleaning list.
//   housekeeping_jobs — what must be cleaned, where, and how often
//                       ("day" = once every day, "week" = once every week)
//   housekeeping_done — one line each time someone finishes a job
// A job counts as done for today (or this week) when it has a line inside
// that day (or week) in the branch's own time. Nothing else stores it.

export const housekeepingJobs = pgTable(
  "housekeeping_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    name: varchar("name", { length: 120 }).notNull(),
    place: varchar("place", { length: 80 }),
    how_often: varchar("how_often", { length: 10 }).default("day").notNull(),
    sort_order: integer("sort_order").default(0).notNull(),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
    // Removed jobs stay so old history keeps its names; they leave the list.
    removed_at: timestamp("removed_at"),
  },
  (t) => [index("housekeeping_jobs_branch_idx").on(t.branch_id)],
);

export const housekeepingDone = pgTable(
  "housekeeping_done",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    job_id: uuid("job_id")
      .notNull()
      .references(() => housekeepingJobs.id, { onDelete: "cascade" }),
    done_by: uuid("done_by").references(() => users.id, { onDelete: "set null" }),
    done_at: timestamp("done_at").defaultNow().notNull(),
    note: text("note"),
  },
  (t) => [
    index("housekeeping_done_job_idx").on(t.job_id, t.done_at),
    index("housekeeping_done_branch_date_idx").on(t.branch_id, t.done_at),
  ],
);
