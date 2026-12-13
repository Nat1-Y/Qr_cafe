import type { TransferMethod } from "@/lib/customer/api";

/** What a receipt's QR code tells us: which bank and the reference to check. */
export interface ReceiptQr {
  method: TransferMethod;
  reference: string;
}

/**
 * The bank and reference in a receipt QR code's text, or null when it isn't
 * a CBE or telebirr receipt. The server still looks the payment up with the
 * bank; this only saves the guest typing it.
 */
export function parseReceiptQr(text: string): ReceiptQr | null {
  const s = text.trim();
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  // CBE: the new receipt link (mbreciept.cbe.com.et/<token>) or the old PDF link (apps.cbe.com.et:100/?id=FT…).
  if (host === "mbreciept.cbe.com.et" || host === "apps.cbe.com.et") return { method: "cbe", reference: s };
  // Bank of Abyssinia: a cs.bankofabyssinia.com slip link holding the FT reference (+ 5 digits).
  if (host === "bankofabyssinia.com" || host.endsWith(".bankofabyssinia.com")) {
    const values = [...url.searchParams.values(), ...url.pathname.split("/")];
    return values.some((v) => /^FT[A-Z0-9]{10}(\d{5})?$/i.test(v.trim())) ? { method: "boa", reference: s } : null;
  }
  // telebirr: transactioninfo.ethiotelecom.et/receipt/<transaction number>
  if (host === "transactioninfo.ethiotelecom.et") {
    const id = url.pathname.split("/").filter(Boolean).pop()?.toUpperCase() ?? "";
    return /^[A-Z0-9]{10,12}$/.test(id) ? { method: "telebirr", reference: id } : null;
  }
  return null;
}

/**
 * Reads the QR code on a receipt screenshot or photo. null when there is none
 * or it can't be read (the guest then types the number). Loads the QR reader
 * only when a photo is chosen.
 */
export async function readReceiptQr(file: Blob): Promise<ReceiptQr | null> {
  try {
    const { readBarcodes } = await import("zxing-wasm/reader");
    const found = await readBarcodes(file, { formats: ["QRCode"], tryHarder: true, maxNumberOfSymbols: 4 });
    for (const b of found) {
      const r = b.isValid ? parseReceiptQr(b.text) : null;
      if (r) return r;
    }
  } catch {
    // reader failed to load or decode: fall back to typing
  }
  return null;
}
