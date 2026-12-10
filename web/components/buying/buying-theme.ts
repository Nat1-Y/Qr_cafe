import {
  BanknoteIcon,
  ClipboardListIcon,
  HistoryIcon,
  PackageCheckIcon,
  ReceiptTextIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  TruckIcon,
  Undo2Icon,
  type IconType,
} from "@/components/icons";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import type { Abilities } from "./buying-types";

// Buying: one word list, one colour per step, one label per status.
// Words: Buying · Ask for items · Request · Waiting for you · Buy order ·
// Goods in · Bill · Pay suppliers · We owe · Return · Supplier · History.

export type BuyingSection = {
  key: string;
  title: string;
  blurb: string;
  href: string;
  icon: IconType;
  tone: Tone;
  /** Who sees this card. */
  show: (a: Abilities) => boolean;
};

export const SECTIONS: BuyingSection[] = [
  {
    key: "approvals",
    title: "Waiting for you",
    blurb: "Approve, send back or reject",
    href: "/dashboard/buying/approvals",
    icon: ShieldCheckIcon,
    tone: tones.rose,
    show: (a) => a.approve,
  },
  {
    key: "requests",
    title: "Requests",
    blurb: "What staff asked for",
    href: "/dashboard/buying/requests",
    icon: ClipboardListIcon,
    tone: tones.sky,
    show: (a) => a.seeAll,
  },
  {
    key: "orders",
    title: "Buy orders",
    blurb: "What we ask suppliers for",
    href: "/dashboard/buying/orders",
    icon: ShoppingCartIcon,
    tone: tones.berry,
    show: (a) => a.seeAll,
  },
  {
    key: "receive",
    title: "Goods in",
    blurb: "Count what came",
    href: "/dashboard/buying/receive",
    icon: PackageCheckIcon,
    tone: tones.mint,
    show: (a) => a.receive,
  },
  {
    key: "bills",
    title: "Bills",
    blurb: "Supplier bills to pay",
    href: "/dashboard/buying/bills",
    icon: ReceiptTextIcon,
    tone: tones.sun,
    show: (a) => a.buy || a.pay,
  },
  {
    key: "suppliers",
    title: "Suppliers & we owe",
    blurb: "Who we buy from, what we owe",
    href: "/dashboard/buying/suppliers",
    icon: TruckIcon,
    tone: tones.ocean,
    show: (a) => a.seeAll,
  },
  {
    key: "payments",
    title: "Payments",
    blurb: "Money paid to suppliers",
    href: "/dashboard/buying/payments",
    icon: BanknoteIcon,
    tone: tones.sea,
    show: (a) => a.pay || a.buy,
  },
  {
    key: "returns",
    title: "Returns",
    blurb: "Bad goods sent back",
    href: "/dashboard/buying/returns",
    icon: Undo2Icon,
    tone: tones.peach,
    show: (a) => a.seeAll,
  },
  {
    key: "history",
    title: "History & reports",
    blurb: "Every step, prices, totals",
    href: "/dashboard/buying/history",
    icon: HistoryIcon,
    tone: tones.lilac,
    show: (a) => a.seeAll,
  },
];

export const sectionOf = (key: string) => SECTIONS.find((s) => s.key === key)!;

// ── statuses ──────────────────────────────────────────────────────────────

export type StatusLook = { label: string; pill: string; dot: string };

const look = (label: string, tone: Tone): StatusLook => ({ label, pill: `${tone.tile} ${tone.ink}`, dot: tone.dot });
const grey: StatusLook = { label: "", pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" };

export const REQUEST_STATUS: Record<string, StatusLook> = {
  draft: { ...grey, label: "Not sent yet" },
  waiting: look("Waiting for approval", tones.sun),
  sent_back: look("Sent back to fix", tones.peach),
  approved: look("Approved", tones.mint),
  rejected: look("Rejected", tones.rose),
  ordered: look("Ordered", tones.berry),
  cancelled: { ...grey, label: "Cancelled" },
};

export const ORDER_STATUS: Record<string, StatusLook> = {
  draft: { ...grey, label: "Not sent yet" },
  waiting: look("Waiting for approval", tones.sun),
  sent_back: look("Sent back to fix", tones.peach),
  rejected: look("Rejected", tones.rose),
  approved: look("Approved", tones.sky),
  ordered: look("Ordered", tones.berry),
  partly_received: look("Part came", tones.ocean),
  received: look("All came", tones.mint),
  closed: look("Closed", tones.sea),
  cancelled: { ...grey, label: "Cancelled" },
};

export const RETURN_STATUS: Record<string, StatusLook> = {
  waiting: look("Waiting for approval", tones.sun),
  sent_back: look("Sent back to fix", tones.peach),
  approved: look("Sent back to supplier", tones.mint),
  rejected: look("Rejected", tones.rose),
  cancelled: { ...grey, label: "Cancelled" },
};

/** What each step in the history is called. */
export const EVENT_WORDS: Record<string, string> = {
  created: "Made",
  edited: "Changed",
  sent: "Sent for approval",
  sent_again: "Fixed and sent again",
  approved: "Approved",
  sent_back: "Sent back to fix",
  rejected: "Rejected",
  cancelled: "Cancelled",
  ordered: "Ordered",
  back_to_approved: "Free to order again",
  received: "Goods came in",
  invoiced: "Bill written",
  bill_cancelled: "Bill cancelled",
  paid: "Paid",
  return_started: "Return started",
  returned: "Sent back to supplier",
  closed: "Closed",
  turned_off: "Turned off",
  turned_on: "Turned on",
};

export const eventWord = (a: string) => EVENT_WORDS[a] ?? a.replace(/_/g, " ");

/** Colour of a history step: green for yes, peach for send back, rose for no. */
export function eventTone(a: string): Tone {
  if (a === "approved" || a === "received" || a === "paid" || a === "returned") return tones.mint;
  if (a === "sent_back") return tones.peach;
  if (a === "rejected" || a === "cancelled" || a === "bill_cancelled") return tones.rose;
  if (a === "sent" || a === "sent_again") return tones.sun;
  if (a === "ordered" || a === "invoiced") return tones.berry;
  return tones.sky;
}

export const DOC_WORDS: Record<string, string> = {
  request: "Request",
  order: "Buy order",
  receipt: "Goods in",
  invoice: "Bill",
  payment: "Payment",
  return: "Return",
  supplier: "Supplier",
};

export const PAY_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "bank", label: "Bank" },
  { value: "telebirr", label: "telebirr" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
] as const;

const itemTones: Tone[] = [tones.sky, tones.peach, tones.lilac, tones.sea, tones.sun, tones.mint, tones.berry, tones.ocean, tones.rose];

/** Same colour for the same thing every time (from its id or name). */
export function toneOf(key: string): Tone {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return itemTones[Math.abs(h) % itemTones.length];
}
