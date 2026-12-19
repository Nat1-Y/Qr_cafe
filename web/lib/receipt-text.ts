import type { TransferMethod } from "@/lib/customer/api";
import { parseReceiptQr, type ReceiptQr } from "@/lib/receipt-qr";

const TELEBIRR_REF = /^[A-Z0-9]{10,12}$/;
const FT_REF = /\b(FT[A-Z0-9]{10})\b/i;
const DASHEN_REF = /\b([A-Z0-9]{10,40})\b/i;

/** OCR often swaps these pairs on a receipt screenshot. */
const OCR_SWAP: Record<string, string> = {
  S: "5",
  "5": "S",
  O: "0",
  "0": "O",
  I: "1",
  "1": "I",
  B: "8",
  "8": "B",
};

function compact(text: string): string {
  return text.replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ");
}

function firstUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s]+/i);
  return m ? m[0].replace(/[),.;]+$/, "") : null;
}

function labeled(text: string, label: RegExp): string | null {
  const m = text.match(label);
  return m?.[1]?.replace(/[^A-Za-z0-9]/g, "") ?? null;
}

/** A telebirr-looking token on a success screenshot when the label was misread. */
function telebirrLooseNumber(text: string): string | null {
  if (!/transfer money|successful|service fee/i.test(text)) return null;
  const hits = [...text.toUpperCase().matchAll(/\b([A-Z0-9]{10,12})\b/g)].map((m) => m[1]);
  return hits.find((h) => /[A-Z]/.test(h) && /\d/.test(h) && !/^\d{4}/.test(h)) ?? null;
}

/**
 * The bank and reference printed on a receipt screenshot. Used when the photo
 * has no readable QR code, so the waiter or guest does not type the number.
 * The bank still looks the payment up; this only reads what is on the picture.
 */
export function parseReceiptText(raw: string): ReceiptQr | null {
  const text = compact(raw);
  const url = firstUrl(text);
  if (url) {
    const fromUrl = parseReceiptQr(url);
    if (fromUrl?.reference) return fromUrl;
  }

  const telebirrNo =
    labeled(text, /(?:Transaction|ransaction|lransaction)\s*Numbe[a-z]{0,3}\s*:?\s*([A-Z0-9]{10,13})/i) ||
    labeled(text, /Invoice\s*No\.?\s*:?\s*([A-Z0-9]{10,12})/i) ||
    telebirrLooseNumber(text);
  const telebirrCue = /telebirr|ethio\s*telecom|transfer money|transaction to|transaction type|invoice no|successful/i.test(text);
  if (telebirrNo && telebirrCue && TELEBIRR_REF.test(telebirrNo.toUpperCase())) {
    return { method: "telebirr", reference: telebirrNo.toUpperCase() };
  }
  // An 11–13 character OCR read of a 10–12 character telebirr number.
  if (telebirrNo && telebirrCue && /^[A-Z0-9]{11,13}$/i.test(telebirrNo)) {
    return { method: "telebirr", reference: telebirrNo.toUpperCase() };
  }

  const ft = text.match(FT_REF)?.[1]?.toUpperCase() ?? null;
  if (ft && /abyssinia/i.test(text)) return { method: "boa", reference: ft };
  if (ft && /commercial bank of ethiopia|\bCBE\b|cbe birr/i.test(text)) return { method: "cbe", reference: ft };

  if (/dashen/i.test(text)) {
    const dashen =
      labeled(text, /Transaction\s*Reference\s*:?\s*([A-Z0-9]{10,40})/i) ||
      labeled(text, /Reference\s*:?\s*([A-Z0-9]{10,40})/i);
    if (dashen && DASHEN_REF.test(dashen)) return { method: "dashen", reference: dashen };
  }

  if (telebirrNo && TELEBIRR_REF.test(telebirrNo.toUpperCase()) && !ft) {
    return { method: "telebirr", reference: telebirrNo.toUpperCase() };
  }
  return null;
}

function addTelebirr(out: Set<string>, value: string) {
  const s = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (TELEBIRR_REF.test(s) || /^[A-Z0-9]{11,13}$/.test(s)) out.add(s);
}

/**
 * Nearby readings of a telebirr number OCR got slightly wrong: 5 for S, an
 * extra letter, and the same for 0/O, 1/I, 8/B. The bank lookup decides.
 */
export function telebirrOcrCandidates(reference: string): string[] {
  const start = reference.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const ordered: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    const s = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!TELEBIRR_REF.test(s) || seen.has(s)) return;
    seen.add(s);
    ordered.push(s);
  };
  push(start);
  if (start.length >= 11 && start.length <= 13) {
    for (let i = 0; i < start.length; i++) push(start.slice(0, i) + start.slice(i + 1));
  }
  for (const cur of [...ordered]) {
    for (let i = 0; i < cur.length; i++) {
      const alt = OCR_SWAP[cur[i]];
      if (alt) push(cur.slice(0, i) + alt + cur.slice(i + 1));
    }
  }
  return ordered.slice(0, 32);
}

/** True when the bank said this number is not a payment, so another OCR reading may be tried. */
export function receiptNumberMissing(reason: string | null | undefined): boolean {
  return /has no payment with that (number|reference)|has no receipt at that link|doesn't match telebirr's receipt/i.test(
    String(reason ?? ""),
  );
}

export function ocrCandidates(method: TransferMethod, reference: string): string[] {
  if (method === "telebirr") return telebirrOcrCandidates(reference);
  return [reference];
}
