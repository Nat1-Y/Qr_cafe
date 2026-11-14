import { pgTable, uuid, text, timestamp, bigint } from "drizzle-orm/pg-core";
import { users } from "./users.table";

// The second sign-in step (a 6-digit code from an authenticator app) for
// platform admins. Kept out of the users table on purpose: user rows are read
// in many places, and this secret must never travel with them.
export const userTwoStep = pgTable("user_two_step", {
  user_id: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  // The app's shared secret, encrypted (see common/security/totp.ts).
  secret: text("secret").notNull(),
  // NULL until the first right code proves the app was set up.
  enabled_at: timestamp("enabled_at"),
  // The last 30-second step a code was accepted for, so a code works once.
  last_step: bigint("last_step", { mode: "number" }),
  created_at: timestamp("created_at").defaultNow(),
  updated_at: timestamp("updated_at").defaultNow(),
});
