import { BadRequestException } from "@nestjs/common";
import type { Paper, PaperItem, PaperPart, SoldReport } from "../../common/print/paper";

// Turns requests and store lists into papers. Prices are never on those: the
// paper lies on a counter, and only the owner and the purchaser may see money.
// What the giving store has is not on them either.

type Line = {
  name: string;
  quantity: number;
  unit: string;
  big_unit: string | null;
  per_big: number | null;
  asked_quantity: number | null;
};

export type PrintableRequest = {
  number: number;
  kind: "item" | "purchase";
  status: string;
  rounds: number;
  from: { name: string | null } | null;
  to: { name: string | null } | null;
  note: string | null;
  requested_by_name: string | null;
  created_at: string | null;
  items: Line[];
};

const TITLE = { item: "Item request", purchase: "Purchase request" } as const;

function stateWord(status: string): string {
  if (status === "done" || status === "received") return "Finished";
  if (status === "sent_back") return "Sent back";
  if (status === "cancelled") return "Cancelled";
  return "Still waiting";
}

function partOf(r: PrintableRequest): PaperPart {
  const info: PaperPart["info"] = [];
  if (r.kind === "item" && r.from?.name) info.push({ label: "From store", value: r.from.name });
  if (r.to?.name) info.push({ label: r.kind === "item" ? "To store" : "For store", value: r.to.name });
  if (r.requested_by_name) info.push({ label: "Asked by", value: r.requested_by_name });
  return {
    number: r.number,
    time: r.created_at,
    info,
    items: r.items.map(
      (l): PaperItem => ({
        name: l.name,
        quantity: l.quantity,
        unit: l.unit,
        big_unit: l.big_unit,
        per_big: l.per_big,
        asked: l.asked_quantity !== l.quantity ? l.asked_quantity : null,
      }),
    ),
    note: r.note,
  };
}

/** One request on its own paper. `fresh`: just sent, so no "still waiting" line. */
export function requestPaper(r: PrintableRequest, fresh = false): Paper {
  const part = partOf(r);
  if (!fresh) part.info.push({ label: "Now", value: stateWord(r.status) });
  else if (r.rounds > 1) part.info.push({ label: "Now", value: "Fixed and sent again" });
  return {
    title: TITLE[r.kind],
    time: new Date().toISOString(),
    parts: [part],
    sign: r.kind === "item" ? ["Given by", "Taken by"] : ["Approved by", "Bought by"],
  };
}

/** Many requests under each other, in the order given. */
export function historyPaper(rows: PrintableRequest[]): Paper {
  return {
    title: "Requests",
    time: new Date().toISOString(),
    parts: rows.map((r) => {
      const part = partOf(r);
      part.title = TITLE[r.kind];
      part.info.push({ label: "Now", value: stateWord(r.status) });
      return part;
    }),
  };
}

export function storePaper(store: string, items: PaperItem[]): Paper {
  return { title: "Items in store", time: new Date().toISOString(), parts: [{ info: [{ label: "Store", value: store }], items }] };
}

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const words = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const listOf = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const amount = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Items sold, with money: only the owner prints it. The page works out the
 * rows; the totals are added up here, so they always match the rows.
 */
export function soldPaper(input: unknown): Paper {
  const body = (input ?? {}) as Record<string, unknown>;
  const sections: SoldReport["sections"] = listOf(body.sections)
    .map((s) => {
      const rows = listOf(s?.rows)
        .map((r) => ({ item: words(r?.item), qty: amount(r?.qty), money: cents(amount(r?.money)) }))
        .filter((r) => r.item && r.qty > 0);
      return {
        section: words(s?.section),
        rows,
        qty: rows.reduce((n, r) => n + r.qty, 0),
        money: cents(rows.reduce((n, r) => n + r.money, 0)),
      };
    })
    .filter((s) => s.rows.length > 0);
  if (!sections.length) throw new BadRequestException("There is nothing to print.");
  return {
    title: "Items sold",
    time: new Date().toISOString(),
    parts: [],
    sold: {
      period: words(body.period),
      filter: words(body.filter),
      sections,
      qty: sections.reduce((n, s) => n + s.qty, 0),
      money: cents(sections.reduce((n, s) => n + s.money, 0)),
      orders: Math.round(amount(body.orders)),
    },
  };
}
