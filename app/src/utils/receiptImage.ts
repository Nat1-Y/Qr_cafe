/**
 * Renders receipt content to a monochrome bitmap (base64 PNG) using a bundled
 * Ethiopic font, so Amharic / Ge'ez text can be printed on ESC/POS thermal
 * printers. Those printers can only print the glyphs baked into their own code
 * pages (Latin, etc.) and cannot encode Ethiopic at all via text commands —
 * the only way to print Amharic is to rasterize it client-side and send it as
 * an image. The bundled font lives at /public/fonts/NotoSansEthiopic-Regular.ttf.
 */

import { tr } from "@/i18n";

export type ReceiptAlign = "left" | "center" | "right";

/**
 * On an order ticket the order number and table number (`big`) and the ordered
 * items (`bigCells`) are big and bold; the waiter's name (`medium`) is a step
 * lighter. As soon as a ticket has one of these, all its other lines print
 * small, so what staff look for stands out. Papers without them (reports,
 * stock papers) keep one normal size.
 */
export type ReceiptBlock =
  | { kind: "title"; text: string }
  | {
      kind: "text";
      text: string;
      align?: ReceiptAlign;
      bold?: boolean;
      large?: boolean;
      /** Very big and bold: the order number and table number. */
      big?: boolean;
      /** A step smaller and lighter than `big`: the waiter's name. */
      medium?: boolean;
      /** A warning the kitchen must not miss: stays normal size on a ticket. */
      warn?: boolean;
      /** Long text (a note): goes on to more lines instead of being cut. */
      wrap?: boolean;
    }
  /** One big number: the customer's (see customerNumberBlocks). */
  | { kind: "number"; text: string }
  | { kind: "divider" }
  | { kind: "gap"; height?: number }
  | {
      kind: "row";
      /** Relative column weights; length must match cells. */
      widths: number[];
      cells: string[];
      align?: ReceiptAlign[];
      bold?: boolean;
      /** Columns to print very big and bold: the item and how many. */
      bigCells?: number[];
      /** Draw a horizontal line through the middle of this row (voided/cancelled item). */
      strike?: boolean;
    };

/** The same block with its words in the chosen language (see src/i18n). */
function translateBlock(b: ReceiptBlock): ReceiptBlock {
  if (b.kind === "title" || b.kind === "text") return { ...b, text: tr(b.text) };
  if (b.kind === "row") return { ...b, cells: b.cells.map((c) => tr(c)) };
  return b;
}

const PRINT_WIDTH = 576; // 80mm @ 203 dpi printable dots
const PADDING = 16;
const FONT_FAMILY = "'Noto Sans Ethiopic', 'Nyala', sans-serif";
// The same letters with a true bold (the .ttf above only has the normal weight).
const BOLD_FAMILY = "'Noto Sans Ethiopic Variable'";

// Most ESC/POS firmwares only accept a limited height for a single GS v 0
// raster command (commonly ~2300 dots); past that the printer loses command
// sync and prints the remaining bitmap bytes as garbage text. Tall receipts
// are therefore split into strips of at most this many dots, each sent as its
// own image section. Splits happen at block boundaries so no text line is torn.
const MAX_STRIP_HEIGHT = 1200;

const FONT_SIZE = 28;
const TITLE_SIZE = 32;
const LARGE_SIZE = 28;
const NUMBER_SIZE = 130;
/** The order number, table number and the ordered items. */
const BIG_SIZE = 54;
/** The waiter's name: easy to read, but lighter than the big lines. */
const MEDIUM_SIZE = 42;
const MEDIUM_WEIGHT = 500;
/** Extra thickness of the customer's number, as a part of its size. */
const NUMBER_STROKE = 0.045;
/** Every other line of a ticket that has big lines. */
const SMALL_SIZE = 22;
/** Bold Amharic letters fill up with ink when they are smaller than this. */
const MIN_BOLD = 16;
/** Letters never get smaller than this many dots: less is only a smudge. */
const MIN_FONT = 8;
const numberFont = (size: number) => `bold ${size}px Arial, sans-serif`;

let fontReady: Promise<void> | null = null;
/** Loads the bundled Ethiopic font into the document once so canvas can use it. */
function ensureEthiopicFont(): Promise<void> {
  if (!fontReady) {
    fontReady = (async () => {
      try {
        if (typeof (window as any).FontFace === "undefined") return;
        const url = `${window.location.origin}/fonts/NotoSansEthiopic-Regular.ttf`;
        const face = new FontFace("Noto Sans Ethiopic", `url(${url})`);
        await face.load();
        (document as any).fonts.add(face);
      } catch (e) {
        console.warn("Ethiopic font load failed for receipt image:", e);
      }
      try {
        // Part of the app's own CSS; a canvas does not load it by itself.
        await document.fonts.load(`bold 28px ${BOLD_FAMILY}`, "ሀA1");
      } catch (e) {
        console.warn("Bold font load failed for receipt image:", e);
      }
    })();
  }
  return fontReady;
}

function fontFor(bold: boolean, size: number, weight: number | "bold" = "bold") {
  return bold && size >= MIN_BOLD
    ? `${weight} ${size}px ${BOLD_FAMILY}, ${FONT_FAMILY}`
    : `${size}px ${FONT_FAMILY}`;
}

/** A block measured at the chosen size: how tall it is and how to draw it. */
interface LaidOutBlock {
  height: number;
  draw: (ctx: CanvasRenderingContext2D, y: number) => void;
}

interface Line {
  text: string;
  size: number;
}

/**
 * Split text into lines that fit `maxWidth`, breaking between words. A word
 * too long for one line makes the letters smaller (down to 45%), and past that
 * it is broken, so nothing is ever cut off.
 */
export function fitLines(
  text: string,
  maxWidth: number,
  size: number,
  measure: (text: string, size: number) => number,
): Line[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [{ text: "", size }];

  const longest = Math.max(...words.map((w) => measure(w, size)));
  if (longest > maxWidth) {
    size = Math.max(
      MIN_FONT,
      Math.floor(size * Math.max(0.45, maxWidth / longest)),
    );
  }

  const lines: Line[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next, size) <= maxWidth) {
      line = next;
      continue;
    }
    if (line) lines.push({ text: line, size });
    line = "";
    for (const ch of Array.from(word)) {
      if (line && measure(line + ch, size) > maxWidth) {
        lines.push({ text: line, size });
        line = "";
      }
      line += ch;
    }
  }
  if (line) lines.push({ text: line, size });
  return lines;
}

/** One line that fits `maxWidth`, with smaller letters when it must. */
function shrinkToFit(
  text: string,
  maxWidth: number,
  size: number,
  measure: (text: string, size: number) => number,
): Line {
  const width = measure(text, size);
  if (width <= maxWidth) return { text, size };
  return {
    text,
    size: Math.max(MIN_FONT, Math.floor((size * maxWidth) / width)),
  };
}

function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (maxWidth <= 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = "…";
  let t = text;
  while (t.length > 0 && ctx.measureText(t + ellipsis).width > maxWidth) {
    t = t.slice(0, -1);
  }
  return t + ellipsis;
}

function drawAligned(
  ctx: CanvasRenderingContext2D,
  text: string,
  boxX: number,
  boxW: number,
  y: number,
  align: ReceiptAlign,
) {
  ctx.textAlign = align;
  const x =
    align === "center"
      ? boxX + boxW / 2
      : align === "right"
        ? boxX + boxW
        : boxX;
  ctx.fillText(truncateToWidth(ctx, text, boxW), x, y);
}

/** Measure one block at `scale` (1 = normal). `quiet`: lines that are not big print small. */
function layoutBlock(
  ctx: CanvasRenderingContext2D,
  b: ReceiptBlock,
  scale: number,
  quiet: boolean,
): LaidOutBlock {
  const px = (n: number) => Math.max(1, Math.round(n * scale));
  const fontPx = (n: number) => Math.max(MIN_FONT, Math.round(n * scale));
  const contentX = PADDING;
  const contentW = PRINT_WIDTH - PADDING * 2;
  const measureFor = (bold: boolean, weight?: number) => (text: string, size: number) => {
    ctx.font = fontFor(bold, size, weight);
    return ctx.measureText(text).width;
  };

  switch (b.kind) {
    case "title":
    case "text": {
      const title = b.kind === "title";
      const big = !title && !!b.big;
      const medium = !title && !big && !!b.medium;
      const weight = medium ? MEDIUM_WEIGHT : undefined;
      const warn = !title && !!b.warn;
      // Small lines are plain, except the ones that matter: totals
      // and notes.
      const bold =
        big ||
        medium ||
        (title ? !quiet : quiet ? warn || !!b.large || !!b.wrap : !!b.bold);
      const base = big
        ? BIG_SIZE
        : medium
          ? MEDIUM_SIZE
          : quiet && !warn
            ? SMALL_SIZE
            : title
              ? TITLE_SIZE
              : b.large
                ? LARGE_SIZE
                : FONT_SIZE;
      const align = title ? "center" : (b.align ?? "left");
      const size = fontPx(base);
      const lineH = size + px(title && !quiet ? 14 : quiet && !big && !medium ? 8 : 12);
      // At the normal size a line stays one line, as it always was.
      const lines =
        scale > 1 || big || medium || (!title && b.wrap)
          ? fitLines(b.text, contentW, size, measureFor(bold, weight))
          : [{ text: b.text, size }];
      return {
        height: lineH * lines.length,
        draw: (c, y) =>
          lines.forEach((line, i) => {
            c.font = fontFor(bold, line.size, weight);
            drawAligned(c, line.text, contentX, contentW, y + i * lineH, align);
          }),
      };
    }
    case "number": {
      // Shrink long numbers so every digit fits on the paper.
      let size = fontPx(NUMBER_SIZE);
      ctx.font = numberFont(size);
      const width = ctx.measureText(b.text).width;
      const full = size;
      if (width > contentW) size = Math.floor((size * contentW) / width);
      // Bigger paper only needs room for the digits that fit on it.
      const height = Math.ceil((scale > 1 ? size : full) * 1.3);
      return {
        height,
        draw: (c, y) => {
          c.font = numberFont(size);
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.fillText(b.text, contentX + contentW / 2, y + height / 2);
          // A little thicker than Arial's own bold.
          c.lineWidth = Math.max(1, size * NUMBER_STROKE);
          c.lineJoin = "round";
          c.strokeStyle = "#000000";
          c.strokeText(b.text, contentX + contentW / 2, y + height / 2);
          c.textBaseline = "top";
        },
      };
    }
    case "divider": {
      const height = px(18);
      return {
        height,
        draw: (c, y) =>
          c.fillRect(contentX, y + Math.floor(height / 2), contentW, px(2)),
      };
    }
    case "gap":
      return { height: px(b.height ?? 12), draw: () => {} };
    case "row": {
      const anyBig = !!b.bigCells?.length;
      const isBig = (i: number) => !!b.bigCells?.includes(i);
      const boldCell = (i: number) => isBig(i) || (!!b.bold && !quiet);
      const cellSize = (i: number) =>
        fontPx(isBig(i) ? BIG_SIZE : quiet ? SMALL_SIZE : FONT_SIZE);
      const size = Math.max(...b.cells.map((_, i) => cellSize(i)));
      const lineH = size + px(quiet && !anyBig ? 8 : 12);
      const totalWeight = b.widths.reduce((a, w) => a + w, 0) || 1;
      const gutter = 6;
      // The widest column holds the name: it may take more lines. Amounts and
      // prices stay on one line, smaller if they must, so no digit is lost.
      const nameCol = b.widths.indexOf(Math.max(...b.widths));
      // On bigger paper the other columns grow with the letters, as long as
      // the name keeps at least 45% of the line.
      const others = totalWeight - b.widths[nameCol];
      const grow =
        scale > 1 && others > 0
          ? Math.max(1, Math.min(scale, (totalWeight * 0.55) / others))
          : 1;
      const weight = (i: number) =>
        i === nameCol ? totalWeight - others * grow : b.widths[i] * grow;
      let x = contentX;
      const cells = b.cells.map((cell, i) => {
        const w = (weight(i) / totalWeight) * contentW;
        const text = String(cell ?? "");
        const lines =
          scale <= 1 && !anyBig
            ? [{ text, size: cellSize(i) }]
            : i === nameCol
              ? fitLines(text, w - gutter, cellSize(i), measureFor(boldCell(i)))
              : [shrinkToFit(text, w - gutter, cellSize(i), measureFor(boldCell(i)))];
        const placed = {
          x,
          w: w - gutter,
          align: b.align?.[i] ?? "left",
          bold: boldCell(i),
          lines,
        };
        x += w;
        return placed;
      });
      const rows = Math.max(1, ...cells.map((cell) => cell.lines.length));
      return {
        height: lineH * rows,
        draw: (c, y) => {
          for (const cell of cells) {
            cell.lines.forEach((line, i) => {
              c.font = fontFor(cell.bold, line.size);
              // Smaller letters stand on the same line as the big ones.
              const drop = Math.round((size - line.size) * 0.8);
              drawAligned(c, line.text, cell.x, cell.w, y + i * lineH + drop, cell.align);
            });
          }
          // Void/cancelled marker: a line struck through the middle of every
          // line of the row, across the full width so it crosses every cell.
          if (b.strike) {
            for (let i = 0; i < rows; i++) {
              c.fillRect(
                contentX,
                y + i * lineH + Math.floor(size * 0.42),
                contentW,
                px(3),
              );
            }
          }
        },
      };
    }
  }
}

/**
 * Small letters have thin grey edges, which the printer drops (it prints only
 * dots darker than half). Turn them black first so small text stays whole.
 */
function darken(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scale: number,
) {
  // Small sizes need more, or a thin "1" goes missing from a price.
  const limit = scale <= 0.6 ? 205 : 170;
  const image = ctx.getImageData(0, 0, width, height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] < limit ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(image, 0, 0);
}

/** Draw one chunk of blocks to a base64 PNG with the given edge paddings. */
function renderChunk(
  blocks: LaidOutBlock[],
  padTop: number,
  padBottom: number,
  scale: number,
): string {
  const totalHeight =
    padTop + padBottom + blocks.reduce((sum, b) => sum + b.height, 0);

  const canvas = document.createElement("canvas");
  canvas.width = PRINT_WIDTH;
  canvas.height = Math.ceil(totalHeight);
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000000";
  ctx.textBaseline = "top";

  let y = padTop;
  for (const b of blocks) {
    b.draw(ctx, y);
    y += b.height;
  }
  if (scale < 1) darken(ctx, canvas.width, canvas.height, scale);

  return canvas.toDataURL("image/png").split(",")[1];
}

/**
 * Render the given blocks to one or more base64-encoded PNGs (no data-URI
 * prefix), sized to fit an 80mm receipt and using the Ethiopic font. Receipts
 * taller than MAX_STRIP_HEIGHT come back as multiple strips — print them as
 * consecutive image sections in the same job.
 *
 * `scale` is the paper size (see PAPER_SIZES): 1 is normal, 0.5 half as long,
 * 2 double. The picture is always as wide as the paper.
 */
export async function renderReceiptImages(
  blocks: ReceiptBlock[],
  scale = 1,
): Promise<string[]> {
  await ensureEthiopicFont();
  const ruler = document.createElement("canvas").getContext("2d")!;
  // Every ticket and receipt line is put in the chosen language here, once.
  const quiet = blocks.some(
    (b) => (b.kind === "text" && (b.big || b.medium)) || (b.kind === "row" && b.bigCells),
  );
  const laidOut = blocks.map((b) =>
    layoutBlock(ruler, translateBlock(b), scale, quiet),
  );

  const chunks: LaidOutBlock[][] = [];
  let current: LaidOutBlock[] = [];
  let height = 0;
  for (const b of laidOut) {
    if (current.length > 0 && height + b.height > MAX_STRIP_HEIGHT) {
      chunks.push(current);
      current = [];
      height = 0;
    }
    current.push(b);
    height += b.height;
  }
  if (current.length > 0) chunks.push(current);
  if (chunks.length === 0) chunks.push([]);

  // Full padding only on the receipt's outer edges; interior strip edges stay
  // flush so the strips read as one continuous ticket.
  const pad = Math.round(PADDING * Math.min(scale, 1));
  return chunks.map((chunk, i) =>
    renderChunk(
      chunk,
      i === 0 ? pad : 0,
      i === chunks.length - 1 ? pad : 0,
      scale,
    ),
  );
}

/** The customer's paper: their number and a thank-you, always in Amharic. */
export function customerNumberBlocks(n: number | null): ReceiptBlock[] {
  return [
    { kind: "number", text: String(n ?? "") },
    { kind: "title", text: "ስለመጡ እናመሰግናለን" },
  ];
}

/** A made-up order, to show on screen or print how a size looks. */
export function sampleTicketBlocks(): ReceiptBlock[] {
  const item = (qty: string, name: string, big = true): ReceiptBlock => ({
    kind: "row",
    widths: [11, 37],
    align: ["center", "left"],
    bold: true,
    cells: [qty, name],
    ...(big ? { bigCells: [0, 1] } : {}),
  });
  return [
    { kind: "text", text: "Order: 12", align: "center", big: true },
    { kind: "title", text: "SAMPLE" },
    { kind: "divider" },
    { kind: "text", text: "Table: #5", align: "center", big: true },
    { kind: "text", text: "Waiter: Sara", align: "center", medium: true },
    { kind: "divider" },
    item("Qty", "Item", false),
    item("X 2", "ማኪያቶ"),
    item("X 1", "ክትፎ ስፔሻል"),
    item("X 3", "Ambo water"),
    { kind: "divider" },
    { kind: "text", text: `Date: ${new Date().toLocaleString()}`, align: "center" },
  ];
}
