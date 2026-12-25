/**
 * Papers for item requests, purchase requests, their history and store lists.
 * The server makes them (shared/print/paper.ts); this draws them for the till's
 * printer. One request prints its items very big, like a kitchen ticket, so
 * anyone can read what to bring. Lists use the normal size to save paper.
 */
import { t, tr } from "@/i18n";
import { brandName } from "@/lib/tenant-brand";
import { paperAmount, type Paper, type PaperItem } from "@/lib/shared/paper";
import type { ReceiptBlock } from "@/utils/receiptImage";
import { itemsSoldBlocks } from "./items-sold-blocks";

/** Longer names get their own line on a list, so they are never cut. */
const NAME_ROOM = 20;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const askedLine = (i: PaperItem): ReceiptBlock[] =>
  i.asked != null ? [{ kind: "text", text: t("Asked for {amount}", { amount: paperAmount(i.asked, i, tr) }) }] : [];

export function requestPaperBlocks(paper: Paper): ReceiptBlock[] {
  if (paper.sold) {
    const { period, filter } = paper.sold;
    return itemsSoldBlocks(paper.sold, { periodLabel: period, sectionLabel: filter, sectionName: (name) => name }, when(paper.time));
  }
  const one = paper.parts.length === 1 && paper.parts[0].number != null;
  const blocks: ReceiptBlock[] = [{ kind: "title", text: brandName() }];
  const heading = one ? `${tr(paper.title)} #${paper.parts[0].number}` : tr(paper.title);
  blocks.push(
    one
      ? { kind: "text", text: heading, align: "center", big: true }
      : { kind: "text", text: heading, align: "center", large: true, bold: true },
    { kind: "text", text: when((one && paper.parts[0].time) || paper.time), align: "center" },
    { kind: "divider" },
  );

  for (const part of paper.parts) {
    if (!one && part.number != null) {
      blocks.push({ kind: "text", text: `${tr(part.title ?? "")} #${part.number}`, large: true, bold: true });
      if (part.time) blocks.push({ kind: "text", text: when(part.time) });
    }
    for (const i of part.info) {
      blocks.push({ kind: "text", text: `${tr(i.label)}: ${tr(i.value)}`, warn: one, wrap: true });
    }
    if (part.info.length && one) blocks.push({ kind: "divider" });
    for (const i of part.items) {
      const amount = paperAmount(i.quantity, i, tr);
      const row = { kind: "row", align: ["left", "right"] as ("left" | "right")[] } as const;
      if (one) {
        blocks.push({ ...row, align: ["left", "right"], widths: [29, 19], cells: [i.name, amount], bigCells: [0, 1] });
      } else if (i.name.length > NAME_ROOM) {
        blocks.push({ kind: "text", text: i.name, wrap: true });
        blocks.push({ ...row, align: ["left", "right"], widths: [4, 44], cells: ["", amount], bold: true });
      } else {
        blocks.push({ ...row, align: ["left", "right"], widths: [27, 21], cells: [i.name, amount] });
      }
      blocks.push(...askedLine(i));
    }
    if (part.note) blocks.push({ kind: "gap", height: 6 }, { kind: "text", text: `${tr("Note")}: ${tr(part.note)}`, warn: one, wrap: true });
    blocks.push({ kind: "divider" });
  }

  for (const s of paper.sign ?? []) {
    blocks.push({ kind: "gap", height: 20 }, { kind: "text", text: `${tr(s)}: ____________________`, warn: one });
  }
  blocks.push({ kind: "gap", height: 16 });
  return blocks;
}
