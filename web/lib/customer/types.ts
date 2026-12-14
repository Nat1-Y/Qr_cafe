// Shapes returned by the guest QR API (backend/src/modules/customer). Kept in
// one place so the screens never reach into raw JSON.

/** not_available: QR ordering is off; no_payment: no way to pay online; closed_now: outside hours. */
export type ClosedReason = "not_available" | "no_payment" | "closed_now";

/** A table the guest can pick. */
export interface GuestTable {
  id: string;
  number: number;
  label: string | null;
}

export interface Landing {
  cafe: {
    name: string;
    /** Set when the café uploaded a logo; it's served at /c/<token>/logo?v=<version>. */
    logo_version?: string | null;
    /** Where the logo is shown from (see withLogoSrc), or an older external URL. */
    logo_url: string | null;
    phone: string | null;
    currency: string;
    welcome_message: string | null;
  };
  tables: GuestTable[];
  ordering: {
    open: boolean;
    reason: ClosedReason | null;
    message: string | null;
    hours: { open: string; close: string } | null;
  };
  options: {
    show_prices: boolean;
    allow_notes: boolean;
    max_items: number;
    /** Guests always pay online before their order goes to the kitchen. */
    pay_first?: boolean;
    /** How guests can pay (Chapa, EthSwitch…). Several → the guest chooses. */
    payment_options?: PaymentOption[];
  };
  session: { token: string; expires_at: string };
}

/** The welcome screen and table list, without a session (server-rendered). */
export type PublicInfo = Omit<Landing, "session">;

export type Availability = "in_stock" | "low" | "out";

export interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  image_url: string | null;
  prep_minutes: number | null;
  availability: Availability;
  popular: boolean;
  /** The café recommends it. */
  recommended: boolean;
  note_presets: string[];
}

export interface MenuGroup {
  key: string;
  name: string;
  items: MenuItem[];
}

export interface MenuSection {
  key: string;
  name: string;
  groups: MenuGroup[];
}

export interface Menu {
  sections: MenuSection[];
}

export type GuestStage = "sent" | "in_kitchen" | "served" | "cancelled";

export interface GuestOrder {
  id: string;
  order_number: number | null;
  table_number: number | null;
  stage: GuestStage;
  paid: boolean;
  waiting_for_staff: boolean;
  created_at: string | null;
  total: number;
  note: string | null;
  customer_name: string | null;
  can_add_items: boolean;
  items: Array<{ name: string; quantity: number; note: string | null; subtotal: number }>;
}

export interface PaymentOption {
  id: string;
  name: string;
}

/** A checkout (guests pay before ordering): where to pay, until it's paid. */
export interface CheckoutStarted {
  /** Null for "pay at the counter" (testing), which has no payment attempt. */
  intent_id: string | null;
  status: PaymentStatus;
  checkout_url: string | null;
  total: number;
  provider: string;
  /** "Pay at the counter" (testing): the order, already sent, unpaid. */
  order?: GuestOrder;
}

export type PaymentStatus = "created" | "pending" | "succeeded" | "failed" | "cancelled" | "expired";

export interface CheckoutState {
  status: PaymentStatus;
  order: GuestOrder | null;
  /** Paid, but the order couldn't be placed — staff will help. */
  needs_help: boolean;
  /** Still open: where to go to finish paying (older servers don't send it). */
  checkout_url?: string | null;
}

export type ChangeReason = "sold_out" | "unavailable" | "price_changed";

export interface MenuChange {
  menu_item_id: string;
  name: string | null;
  reason: ChangeReason;
  price?: number;
}

export interface OrderLineInput {
  menu_item_id: string;
  quantity: number;
  note?: string;
  seen_price?: number;
}
