// Shapes the Buying server sends (backend/src/modules/procurement).

export type Abilities = {
  ask: boolean;
  approve: boolean;
  buy: boolean;
  receive: boolean;
  pay: boolean;
  seeAll: boolean;
};

export type BuyingMe = {
  abilities: Abilities;
  settings: { approval_limit: number };
  tasks: {
    my_open_requests: number;
    my_sent_back: number;
    to_approve: number;
    to_order: number;
    orders_sent_back: number;
    to_receive: number;
  };
  owed: { owed: number; late: number; suppliers_owed: number } | null;
};

export type PickItem = {
  id: string;
  name: string;
  unit: string | null;
  base_unit: string | null;
  pieces_per_unit: number;
  min_quantity: number;
  in_stock: number;
  last_price: number | null;
  last_price_unit: string | null;
  last_supplier: { id: string; name: string } | null;
};

export type Line = {
  /** Only on screen, to keep React keys steady. */
  key: string;
  inventory_item_id: string | null;
  name: string;
  quantity: number;
  unit: string | null;
  pieces_per_unit: number;
  note?: string | null;
  unit_price?: number;
};

export type Place = { id: string; name: string; location_type: string; is_default: boolean };

export type BuyEvent = { id: string; action: string; note: string | null; at: string; by: string | null };

export type RequestRow = {
  id: string;
  number: number;
  code: string;
  status: string;
  needed_by: string | null;
  reason: string | null;
  requested_by: string | null;
  requested_by_name: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  rounds: number;
  sent_at: string | null;
  order_id: string | null;
  order_code?: string | null;
  created_at: string;
  updated_at: string;
  item_count?: number;
  items: Array<Omit<Line, "key"> & { id: string }>;
};

export type OrderLine = {
  id: string;
  inventory_item_id: string | null;
  name: string;
  quantity: number;
  unit: string | null;
  pieces_per_unit: number;
  unit_price: number;
  line_total: number;
  received_qty: number;
  rejected_qty: number;
  returned_qty: number;
  still_to_come: number;
  can_return: number;
  gross_price: number;
};

export type OrderRow = {
  id: string;
  number: number;
  code: string;
  status: string;
  supplier_id: string;
  supplier_name: string | null;
  location_id: string | null;
  location_name?: string | null;
  expected_date: string | null;
  note: string | null;
  prices_include_vat: boolean;
  vat_percent: number;
  subtotal: number;
  vat: number;
  total: number;
  created_by_name: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  rounds: number;
  sent_at: string | null;
  ordered_at: string | null;
  created_at: string;
  updated_at: string;
  item_count?: number;
  item_names?: string[];
  received_value?: number;
  billed?: number;
  items?: OrderLine[];
};

export type OrderDetail = {
  order: OrderRow;
  supplier: { id: string; name: string; phone: string | null; address: string | null; tin: string | null; credit_days: number } | null;
  items: OrderLine[];
  requests: { id: string; code: string; requested_by_name: string | null }[];
  receipts: {
    id: string;
    code: string;
    received_at: string;
    received_by_name: string | null;
    location_name: string | null;
    note: string | null;
    lines: { name: string; unit: string | null; accepted_qty: number; rejected_qty: number; reason: string | null }[];
  }[];
  invoices: {
    id: string;
    code: string;
    supplier_invoice_no: string | null;
    invoice_date: string;
    due_date: string | null;
    total: number;
    expected_total: number | null;
    is_void: boolean;
  }[];
  returns: { id: string; code: string; status: string; total: number; reason: string | null; created_by_name: string | null; created_at: string }[];
  money: { received_value: number; billed: number; not_billed: number };
  events: BuyEvent[];
};

export type Supplier = {
  id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  tin: string | null;
  bank_account: string | null;
  credit_days: number;
  what_they_sell: string | null;
  note: string | null;
  is_active: boolean;
  billed?: number;
  paid?: number;
  returned?: number;
  owes?: number;
  late?: number;
  next_due?: string | null;
  orders?: number;
};

export type Bill = {
  id: string;
  code: string;
  supplier_id: string;
  supplier_name: string | null;
  order_id: string | null;
  order_code: string | null;
  supplier_invoice_no: string | null;
  invoice_date: string;
  due_date: string | null;
  total: number;
  expected_total: number | null;
  paid: number;
  open: number;
  late_days: number;
  note: string | null;
  is_void: boolean;
  created_by_name: string | null;
};

export type Payment = {
  id: string;
  code: string;
  supplier_id: string;
  supplier_name: string | null;
  amount: number;
  method: string;
  reference: string | null;
  paid_at: string;
  note: string | null;
  in_expenses: boolean;
  created_by_name: string | null;
};

export type ReturnRow = {
  id: string;
  code: string;
  status: string;
  supplier_id: string;
  supplier_name?: string | null;
  order_id: string;
  order_code?: string | null;
  reason: string | null;
  total: number;
  rounds: number;
  created_by: string | null;
  created_by_name: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
};
