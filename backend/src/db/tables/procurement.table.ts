import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  numeric,
  boolean,
  date,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { tenantColumns } from "./_tenant";
import { users } from "./users.table";
import { inventoryItems } from "./inventory-items.table";
import { stockLocations } from "./stock-locations.table";

// Buying (procurement). One branch buys from its suppliers:
//
//   suppliers                 who we buy from
//   purchase_requests (+items) "we need this" from any staff  → approval
//   purchase_orders   (+items) what we ask a supplier for     → approval when big
//   goods_receipts    (+items) what really came in            → stock goes up
//   purchase_invoices          the supplier's bill            → we owe them
//   supplier_payments          money we paid                  → an expense
//   purchase_returns  (+items) bad goods sent back            → stock goes down
//   purchase_events            every step, who did it, and their note
//
// What we owe a supplier is never stored: invoices − payments − returns.
// Money is numeric(12,2) birr. Amounts of goods are numeric(12,3) in the
// unit written on the line; `pieces_per_unit` turns them into the store's
// own (base) unit when stock moves.

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    name: varchar("name", { length: 160 }).notNull(),
    contact_person: varchar("contact_person", { length: 120 }),
    phone: varchar("phone", { length: 40 }),
    email: varchar("email", { length: 160 }),
    address: varchar("address", { length: 240 }),
    tin: varchar("tin", { length: 40 }),
    bank_account: varchar("bank_account", { length: 120 }),
    // Days we have to pay after the bill (0 = pay at once).
    credit_days: integer("credit_days").default(0).notNull(),
    what_they_sell: varchar("what_they_sell", { length: 240 }),
    note: text("note"),
    is_active: boolean("is_active").default(true).notNull(),
    created_by: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("suppliers_branch_idx").on(t.branch_id)],
);

export const purchaseRequests = pgTable(
  "purchase_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    number: integer("number").notNull(),
    // draft · waiting · sent_back · approved · rejected · ordered · cancelled
    status: varchar("status", { length: 20 }).default("draft").notNull(),
    needed_by: date("needed_by"),
    reason: text("reason"),
    requested_by: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    decided_by: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decided_at: timestamp("decided_at"),
    decision_note: text("decision_note"),
    // How many times it was sent for approval (1 = first time).
    rounds: integer("rounds").default(0).notNull(),
    sent_at: timestamp("sent_at"),
    order_id: uuid("order_id"),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("purchase_requests_number_idx").on(t.branch_id, t.number),
    index("purchase_requests_status_idx").on(t.branch_id, t.status),
  ],
);

export const purchaseRequestItems = pgTable(
  "purchase_request_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    request_id: uuid("request_id")
      .notNull()
      .references(() => purchaseRequests.id, { onDelete: "cascade" }),
    inventory_item_id: uuid("inventory_item_id").references(() => inventoryItems.id, { onDelete: "set null" }),
    name: varchar("name", { length: 200 }).notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull(),
    unit: varchar("unit", { length: 50 }),
    pieces_per_unit: integer("pieces_per_unit").default(1).notNull(),
    note: varchar("note", { length: 240 }),
    sort_order: integer("sort_order").default(0).notNull(),
  },
  (t) => [index("purchase_request_items_request_idx").on(t.request_id)],
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    number: integer("number").notNull(),
    supplier_id: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    // draft · waiting · sent_back · rejected · approved · ordered
    // · partly_received · received · closed · cancelled
    status: varchar("status", { length: 20 }).default("draft").notNull(),
    location_id: uuid("location_id").references(() => stockLocations.id, { onDelete: "set null" }),
    expected_date: date("expected_date"),
    note: text("note"),
    prices_include_vat: boolean("prices_include_vat").default(true).notNull(),
    vat_percent: numeric("vat_percent", { precision: 5, scale: 2 }).default("15").notNull(),
    subtotal: numeric("subtotal", { precision: 12, scale: 2 }).default("0").notNull(),
    vat: numeric("vat", { precision: 12, scale: 2 }).default("0").notNull(),
    total: numeric("total", { precision: 12, scale: 2 }).default("0").notNull(),
    created_by: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    decided_by: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decided_at: timestamp("decided_at"),
    decision_note: text("decision_note"),
    rounds: integer("rounds").default(0).notNull(),
    sent_at: timestamp("sent_at"),
    ordered_at: timestamp("ordered_at"),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("purchase_orders_number_idx").on(t.branch_id, t.number),
    index("purchase_orders_status_idx").on(t.branch_id, t.status),
    index("purchase_orders_supplier_idx").on(t.supplier_id),
  ],
);

export const purchaseOrderItems = pgTable(
  "purchase_order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    order_id: uuid("order_id")
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: "cascade" }),
    inventory_item_id: uuid("inventory_item_id").references(() => inventoryItems.id, { onDelete: "set null" }),
    name: varchar("name", { length: 200 }).notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull(),
    unit: varchar("unit", { length: 50 }),
    pieces_per_unit: integer("pieces_per_unit").default(1).notNull(),
    unit_price: numeric("unit_price", { precision: 12, scale: 2 }).default("0").notNull(),
    received_qty: numeric("received_qty", { precision: 12, scale: 3 }).default("0").notNull(),
    rejected_qty: numeric("rejected_qty", { precision: 12, scale: 3 }).default("0").notNull(),
    returned_qty: numeric("returned_qty", { precision: 12, scale: 3 }).default("0").notNull(),
    sort_order: integer("sort_order").default(0).notNull(),
  },
  (t) => [index("purchase_order_items_order_idx").on(t.order_id)],
);

export const goodsReceipts = pgTable(
  "goods_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    number: integer("number").notNull(),
    order_id: uuid("order_id")
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: "cascade" }),
    location_id: uuid("location_id").references(() => stockLocations.id, { onDelete: "set null" }),
    note: text("note"),
    received_by: uuid("received_by").references(() => users.id, { onDelete: "set null" }),
    received_at: timestamp("received_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("goods_receipts_number_idx").on(t.branch_id, t.number),
    index("goods_receipts_order_idx").on(t.order_id),
  ],
);

export const goodsReceiptItems = pgTable(
  "goods_receipt_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    receipt_id: uuid("receipt_id")
      .notNull()
      .references(() => goodsReceipts.id, { onDelete: "cascade" }),
    order_item_id: uuid("order_item_id")
      .notNull()
      .references(() => purchaseOrderItems.id, { onDelete: "cascade" }),
    accepted_qty: numeric("accepted_qty", { precision: 12, scale: 3 }).default("0").notNull(),
    rejected_qty: numeric("rejected_qty", { precision: 12, scale: 3 }).default("0").notNull(),
    reason: varchar("reason", { length: 240 }),
  },
  (t) => [index("goods_receipt_items_receipt_idx").on(t.receipt_id)],
);

export const purchaseInvoices = pgTable(
  "purchase_invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    number: integer("number").notNull(),
    supplier_id: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    order_id: uuid("order_id").references(() => purchaseOrders.id, { onDelete: "set null" }),
    supplier_invoice_no: varchar("supplier_invoice_no", { length: 80 }),
    invoice_date: date("invoice_date").notNull(),
    due_date: date("due_date"),
    subtotal: numeric("subtotal", { precision: 12, scale: 2 }).default("0").notNull(),
    vat: numeric("vat", { precision: 12, scale: 2 }).default("0").notNull(),
    total: numeric("total", { precision: 12, scale: 2 }).notNull(),
    // What the goods that came in are worth, when the bill was written down.
    expected_total: numeric("expected_total", { precision: 12, scale: 2 }),
    note: text("note"),
    is_void: boolean("is_void").default(false).notNull(),
    created_by: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("purchase_invoices_number_idx").on(t.branch_id, t.number),
    index("purchase_invoices_supplier_idx").on(t.supplier_id),
  ],
);

export const supplierPayments = pgTable(
  "supplier_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    number: integer("number").notNull(),
    supplier_id: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    invoice_id: uuid("invoice_id").references(() => purchaseInvoices.id, { onDelete: "set null" }),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    // cash · bank · telebirr · cheque · other
    method: varchar("method", { length: 20 }).default("cash").notNull(),
    reference: varchar("reference", { length: 120 }),
    paid_at: timestamp("paid_at").defaultNow().notNull(),
    note: text("note"),
    expense_id: uuid("expense_id"),
    created_by: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("supplier_payments_number_idx").on(t.branch_id, t.number),
    index("supplier_payments_supplier_idx").on(t.supplier_id),
  ],
);

export const purchaseReturns = pgTable(
  "purchase_returns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    number: integer("number").notNull(),
    supplier_id: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    order_id: uuid("order_id")
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: "cascade" }),
    location_id: uuid("location_id").references(() => stockLocations.id, { onDelete: "set null" }),
    // waiting · sent_back · approved · rejected · cancelled
    status: varchar("status", { length: 20 }).default("waiting").notNull(),
    reason: text("reason"),
    total: numeric("total", { precision: 12, scale: 2 }).default("0").notNull(),
    created_by: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    decided_by: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decided_at: timestamp("decided_at"),
    decision_note: text("decision_note"),
    rounds: integer("rounds").default(1).notNull(),
    created_at: timestamp("created_at").defaultNow().notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("purchase_returns_number_idx").on(t.branch_id, t.number),
    index("purchase_returns_status_idx").on(t.branch_id, t.status),
  ],
);

export const purchaseReturnItems = pgTable(
  "purchase_return_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    return_id: uuid("return_id")
      .notNull()
      .references(() => purchaseReturns.id, { onDelete: "cascade" }),
    order_item_id: uuid("order_item_id")
      .notNull()
      .references(() => purchaseOrderItems.id, { onDelete: "cascade" }),
    quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull(),
    unit_price: numeric("unit_price", { precision: 12, scale: 2 }).default("0").notNull(),
  },
  (t) => [index("purchase_return_items_return_idx").on(t.return_id)],
);

export const purchaseEvents = pgTable(
  "purchase_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    // request · order · receipt · invoice · payment · return · supplier
    doc_type: varchar("doc_type", { length: 20 }).notNull(),
    doc_id: uuid("doc_id").notNull(),
    // created · edited · sent · approved · sent_back · rejected · cancelled
    // · ordered · received · invoiced · paid · returned · closed
    action: varchar("action", { length: 20 }).notNull(),
    note: text("note"),
    by_user: uuid("by_user").references(() => users.id, { onDelete: "set null" }),
    at: timestamp("at").defaultNow().notNull(),
  },
  (t) => [
    index("purchase_events_doc_idx").on(t.doc_id, t.at),
    index("purchase_events_branch_idx").on(t.branch_id, t.at),
  ],
);
