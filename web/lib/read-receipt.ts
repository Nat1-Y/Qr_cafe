import { ocrReceipt } from "@/lib/receipt-ocr";
import { readReceiptQr, type ReceiptQr } from "@/lib/receipt-qr";
import { ocrCandidates, parseReceiptText } from "@/lib/receipt-text";

export type ReadReceipt = ReceiptQr & {
  /** Other OCR readings to try if the bank has no payment for `reference`. */
  candidates: string[];
  from: "qr" | "ocr";
};

/**
 * Bank and transaction number from a receipt photo: the QR code first, then
 * the printed words. Null when neither can be read.
 */
export async function readReceipt(file: Blob): Promise<ReadReceipt | null> {
  const qr = await readReceiptQr(file);
  if (qr?.reference) return { ...qr, candidates: [qr.reference], from: "qr" };

  const text = await ocrReceipt(file);
  const parsed = parseReceiptText(text);
  if (parsed?.reference) {
    return { ...parsed, candidates: ocrCandidates(parsed.method, parsed.reference), from: "ocr" };
  }
  if (qr) return { ...qr, candidates: [], from: "qr" };
  return parsed ? { ...parsed, candidates: [], from: "ocr" } : null;
}
