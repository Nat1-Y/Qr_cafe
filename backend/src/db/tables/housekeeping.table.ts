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

// Cleaning problems: someone saw a place that is not clean, took a photo,
// wrote where it is, and sent it to one person.
//   housekeeping_problems      — the problem now: where, who has it, clean or not
//   housekeeping_problem_steps — every step, in order ("sent", "passed" to
//                                someone else, "cleaned", "not_clean" again)
//   housekeeping_photos        — the pictures. Uploaded first (step_id empty),
//                                then joined to the step that uses them.

export const housekeepingProblems = pgTable(
  "housekeeping_problems",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    place: varchar("place", { length: 80 }).notNull(),
    // "open" = not clean yet, "clean" = cleaned
    status: varchar("status", { length: 10 }).default("open").notNull(),
    sent_by: uuid("sent_by").references(() => users.id, { onDelete: "set null" }),
    // Who must clean it (or pass it on) now.
    sent_to: uuid("sent_to").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
    cleaned_at: timestamp("cleaned_at"),
    // Sent by mistake and taken back.
    removed_at: timestamp("removed_at"),
  },
  (t) => [index("housekeeping_problems_branch_idx").on(t.branch_id, t.status, t.updated_at)],
);

export const housekeepingProblemSteps = pgTable(
  "housekeeping_problem_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    problem_id: uuid("problem_id")
      .notNull()
      .references(() => housekeepingProblems.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 12 }).notNull(),
    by_user: uuid("by_user").references(() => users.id, { onDelete: "set null" }),
    to_user: uuid("to_user").references(() => users.id, { onDelete: "set null" }),
    note: text("note"),
    created_at: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("housekeeping_problem_steps_problem_idx").on(t.problem_id, t.created_at)],
);

export const housekeepingPhotos = pgTable(
  "housekeeping_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    step_id: uuid("step_id").references(() => housekeepingProblemSteps.id, { onDelete: "cascade" }),
    uploaded_by: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    mime: varchar("mime", { length: 40 }).notNull(),
    // Base64 of the picture (already made small on the phone).
    data: text("data").notNull(),
    bytes: integer("bytes").notNull(),
    created_at: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("housekeeping_photos_step_idx").on(t.step_id),
    index("housekeeping_photos_branch_idx").on(t.branch_id, t.created_at),
  ],
);
