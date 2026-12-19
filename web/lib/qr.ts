// Staff-side helpers for QR self-ordering: where the café's QR code points,
// the guest page's pictures, and the typed shapes of the owner's QR settings
// and guest menu.
import { API_BASE } from "./api";

export interface QrSettings {
  enabled: boolean;
  showPrices: boolean;
  allowNotes: boolean;
  welcomeMessage: string;
  /** The café's name on the guest page; empty means the branch name. */
  displayName: string;
  maxItemsPerOrder: number;
  orderingHours: { open: string; close: string } | null;
}

/** How guests can pay here (they always pay online before ordering). */
export interface QrPayments {
  /** At least one way to pay is on; without one guests can't order from phones. */
  ready: boolean;
  options: Array<{ id: string; name: string }>;
  /** Only the test gateway online: no real money is taken. */
  test_only: boolean;
  /** TESTING ONLY: guests may order now and pay at the counter. */
  counter?: boolean;
}

export interface SectionRouting {
  key: string;
  name: string;
  printer: string | null;
  routed: boolean;
}

/** The café's one guest QR code. */
export interface CafeQr {
  token: string | null;
  rotated_at: string | null;
}

export interface NamedAccount {
  account: string;
  name: string;
}

/** The café's own accounts guests can pay into ("pay by transfer"). "" = not set. */
export interface TransferAccounts {
  telebirrPhone: string;
  telebirrName: string;
  cbeAccount: string;
  cbeName: string;
  /** Bank of Abyssinia. */
  boaAccount: string;
  boaName: string;
  awashAccount: string;
  awashName: string;
  dashenAccount: string;
  dashenName: string;
  /** Every account of each bank. Older saves only have the single fields above. */
  lists?: {
    telebirr: NamedAccount[];
    cbe: NamedAccount[];
    boa: NamedAccount[];
    awash: NamedAccount[];
    dashen: NamedAccount[];
  };
}

export interface QrSettingsResponse {
  branch: { name: string; phone: string | null };
  cafe_qr: CafeQr;
  guest_base_url: string | null;
  /** The guest page's logo, if one was uploaded. */
  logo: { version: string } | null;
  settings: QrSettings;
  payments: QrPayments;
  transfer_accounts: TransferAccounts;
  sections: SectionRouting[];
}

export interface QrTable {
  id: string;
  table_number: number;
  status: string;
  label: string | null;
  /** Shown in the guest app's "Which table are you at?" list. */
  qr_enabled: boolean;
  /** The waiter responsible for this table; QR orders are attributed to them. */
  assigned_waiter_id: string | null;
  assigned_waiter_name: string | null;
}

/**
 * The address guests' phones open. Set NEXT_PUBLIC_GUEST_BASE_URL to your
 * public web address (e.g. https://order.mycafe.et) so cards printed from any
 * computer point at the right place; otherwise the address this page was
 * opened from is used.
 */
export function guestBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_GUEST_BASE_URL;
  if (configured) return configured.replace(/\/+$/, "");
  if (typeof window === "undefined") return "";
  return window.location.origin;
}

/** The address in the café's QR code: guests open it, pick their table and order. */
export function cafeGuestUrl(token: string): string {
  return `${guestBaseUrl()}/c/${token}`;
}

/** True when the QR would point at this computer only (phones can't open it). */
export function pointsAtLocalhost(): boolean {
  try {
    const host = new URL(guestBaseUrl()).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  } catch {
    return false;
  }
}

/** Plain-language table name, e.g. "Table 7 · Terrace". */
export function tableTitle(t: Pick<QrTable, "table_number" | "label">): string {
  return t.label ? `Table ${t.table_number} · ${t.label}` : `Table ${t.table_number}`;
}

/** The guest page's logo as the dashboard shows it (served by the public guest API). */
export function guestLogoUrl(cafeToken: string, version: string): string {
  return `${API_BASE}/public/c/${cafeToken}/logo?v=${version}`;
}

/** A menu item's guest photo. Without a version it's an older picture stored on the item. */
export function guestPhotoUrl(cafeToken: string, itemId: string, version: string | null): string {
  return `${API_BASE}/public/c/${cafeToken}/menu/items/${itemId}/image${version ? `?v=${version}` : ""}`;
}

export type StockLevel = "in_stock" | "low" | "out";

/** One café item as the owner manages it on the guest menu page. */
export interface GuestMenuItem {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  /** On sale everywhere (waiters, till and QR). */
  is_available: boolean;
  /** Hidden from the QR menu only. */
  hidden: boolean;
  recommended: boolean;
  /** Among the café's best sellers lately. */
  popular: boolean;
  availability: StockLevel;
  photo_version: string | null;
  /** An older picture set on the item: an external URL, or "inline". */
  legacy_image: string | null;
}

export interface GuestMenuSection {
  key: string;
  name: string;
  groups: Array<{ key: string; name: string; items: GuestMenuItem[] }>;
}

export interface GuestMenuResponse {
  cafe_token: string | null;
  sections: GuestMenuSection[];
}

export type GuestMenuPatch = Partial<Pick<GuestMenuItem, "description" | "is_available" | "hidden" | "recommended">>;
