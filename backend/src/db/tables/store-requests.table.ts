import { pgTable, uuid, varchar, text, integer, boolean, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { tenantColumns } from "./_tenant";
import { users } from "./users.table";
import { inventoryItems } from "./inventory-items.table";
import { stockLocations } from "./stock-locations.table";

// Simple requests from storekeepers (Store → Item request / Purchase request).
//
//   kind "item"      move items from another store into mine
//                    waiting_store (that store's keeper, who may change the
//                    amounts) → waiting_owner → done (the items move at once)
//                    If the owner set the final approver to the store, the
//                    store's OK finishes the request and the items move.
//   kind "purchase"  buy items for my store
//                    waiting_owner → approved (the purchaser buys) → bought
//                    → received (stock goes into the store)
//                    With "F&B manager checks purchases" on for the business
//                    (platform admin → Businesses), after bought:
//                    → checking (the F&B manager measures, may change the
//                    amounts) → final_check (the owner gives the final OK)
//                    → received (stock goes in at once, no Receive tap)
//
// Any approver may send it back with a note (status sent_back); the
// requester fixes it and sends it again. In the F&B steps, the F&B manager
// sends it back to the purchaser (approved again) and the owner sends it back
// to the F&B manager (checking again). The requester may cancel it before
// it is done.
export const storeRequests = pgTable(
  "store_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    number: integer("number").notNull(),
    kind: varchar("kind", { length: 12 }).notNull(),
    status: varchar("status", { length: 20 }).notNull(),
    // Item request: the store the items come from.
    from_location_id: uuid("from_location_id").references(() => stockLocations.id, { onDelete: "set null" }),
    // The requester's store: where the items go.
    to_location_id: uuid("to_location_id").references(() => stockLocations.id, { onDelete: "set null" }),
    note: text("note"),
    // The last "send back" note.
    back_note: text("back_note"),
    rounds: integer("rounds").default(1).notNull(),
    requested_by: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    store_ok_by: uuid("store_ok_by").references(() => users.id, { onDelete: "set null" }),
    store_ok_at: timestamp("store_ok_at"),
    owner_ok_by: uuid("owner_ok_by").references(() => users.id, { onDelete: "set null" }),
    owner_ok_at: timestamp("owner_ok_at"),
    bought_by: uuid("bought_by").references(() => users.id, { onDelete: "set null" }),
    bought_at: timestamp("bought_at"),
    bought_note: text("bought_note"),
    received_by: uuid("received_by").references(() => users.id, { onDelete: "set null" }),
    received_at: timestamp("received_at"),
    sent_back_by: uuid("sent_back_by").references(() => users.id, { onDelete: "set null" }),
    transfer_id: uuid("transfer_id"),
    // The F&B steps, fixed when the request is sent: flipping the setting
    // later does not change requests already on their way.
    fb_check: boolean("fb_check").default(false).notNull(),
    checked_by: uuid("checked_by").references(() => users.id, { onDelete: "set null" }),
    checked_at: timestamp("checked_at"),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("store_requests_number_idx").on(t.branch_id, t.number),
    index("store_requests_status_idx").on(t.branch_id, t.status),
  ],
);

export const storeRequestItems = pgTable(
  "store_request_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    request_id: uuid("request_id")
      .notNull()
      .references(() => storeRequests.id, { onDelete: "cascade" }),
    // Empty for a new item typed by hand (purchase only); made when received.
    inventory_item_id: uuid("inventory_item_id").references(() => inventoryItems.id, { onDelete: "set null" }),
    name: varchar("name", { length: 200 }).notNull(),
    unit: varchar("unit", { length: 50 }).notNull(),
    quantity: integer("quantity").notNull(),
    // What was asked for, when the giving store's keeper changed the amount.
    asked_quantity: integer("asked_quantity"),
    sort_order: integer("sort_order").default(0).notNull(),
  },
  (t) => [index("store_request_items_request_idx").on(t.request_id)],
);
