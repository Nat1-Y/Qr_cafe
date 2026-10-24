import {
  pgTable,
  uuid,
  integer,
  varchar,
  text,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { orders } from "./orders.table";
import { customerSessions } from "./customer-sessions.table";
import { tenantColumns } from "./_tenant";

// An attempt to collect money through a payment provider (Chapa, Telebirr, ...).
// When an intent succeeds, the normal `payments` row is still written through
// PaymentService.create — this table is the provider-side audit trail, never
// the ledger.
//
// Two kinds:
//   - paying for an existing order (order_id set from the start);
//   - a guest's pay-first checkout: no order yet. `checkout` holds the priced
//     cart and table; the order is created only once the payment succeeds,
//     and order_id is filled in then.
//
// amount_cents is real cents (1 ETB = 100). Orders/payments store whole birr,
// so convert at the boundary.
export const paymentIntents = pgTable(
  "payment_intents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    order_id: uuid("order_id").references(() => orders.id, { onDelete: "cascade" }),
    // Pay-first checkout: what the guest is paying for (see GuestCheckoutService).
    checkout: jsonb("checkout"),
    customer_session_id: uuid("customer_session_id").references(() => customerSessions.id, { onDelete: "set null" }),
    provider: varchar("provider", { length: 32 }).notNull(),
    amount_cents: integer("amount_cents").notNull(),
    currency: varchar("currency", { length: 3 }).default("ETB").notNull(),
    // created | pending | succeeded | failed | cancelled | expired
    status: varchar("status", { length: 20 }).default("created").notNull(),
    provider_ref: varchar("provider_ref", { length: 128 }),
    checkout_url: text("checkout_url"),
    raw: jsonb("raw"),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    // NULL provider_refs don't collide (Postgres treats NULLs as distinct).
    uniqueIndex("payment_intents_provider_ref_idx").on(t.provider, t.provider_ref),
    index("payment_intents_order_id_idx").on(t.order_id),
    index("payment_intents_session_idx").on(t.customer_session_id),
  ],
);
