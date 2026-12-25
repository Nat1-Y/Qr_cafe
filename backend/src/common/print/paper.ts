// GENERATED FILE — do not edit. Edit shared/print/paper.ts and run `node scripts/sync-shared.mjs`.
// The papers for item requests, purchase requests, their history and a store's
// item list. The server makes one as plain data; the till draws it on its
// printer and the web app shows it in a normal print window, so both look the
// same. Labels are English: each app translates them when it prints.
//
// This file is copied into backend/, web/ and app/ by scripts/sync-shared.mjs.
// Edit it in shared/ only.

export type PaperItem = {
  name: string;
  quantity: number;
  unit: string;
  /** The bigger unit, when there is one: a bottle of 40 shots. */
  big_unit?: string | null;
  per_big?: number | null;
  /** What was asked for first, when the amount was changed. */
  asked?: number | null;
};

export type PaperPart = {
  /** Heading over these items (history: one part per request). */
  title?: string;
  number?: number;
  time?: string | null;
  /** "From" / "To" / "Asked by" and so on. */
  info: { label: string; value: string }[];
  items: PaperItem[];
  note?: string | null;
};

export type Paper = {
  title: string;
  /** When it was made (ISO). */
  time: string;
  parts: PaperPart[];
  /** Lines to sign on. */
  sign?: string[];
};

/** "2 bottle + 5 shot", or "12 kg". `tr` puts the unit in the reader's language. */
export function paperAmount(quantity: number, item: PaperItem, tr: (s: string) => string): string {
  const per = item.per_big ?? 0;
  if (!item.big_unit || per <= 1 || quantity < per) return `${quantity} ${tr(item.unit)}`;
  const whole = Math.floor(quantity / per);
  const rest = quantity % per;
  return `${whole} ${tr(item.big_unit)}${rest ? ` + ${rest} ${tr(item.unit)}` : ""}`;
}
