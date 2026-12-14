import type { TransferMethod } from "@/lib/customer/api";

/** What a receipt's QR code tells us: which bank and the reference to check. */
export interface ReceiptQr {
  method: TransferMethod;
  /** "" when the code only says which bank (Dashen's): the guest types the number. */
  reference: string;
}

/** Dashen's QR code: a code only Dashen's own app can open. It tells us the bank, not the number. */
const DASHEN_APP_CODE = /^superappreceipt_[0-9a-f]{16,64}\.[0-9a-f]{16,64}$/i;

/**
 * The bank and reference in a receipt QR code's text, or null when it isn't
 * a receipt from a bank we check (telebirr, CBE, BOA, Awash, Dashen). The server still looks the payment up with the
 * bank; this only saves the guest typing it.
 */
export function parseReceiptQr(text: string): ReceiptQr | null {
  const s = text.trim();
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    if (DASHEN_APP_CODE.test(s)) return { method: "dashen", reference: "" };
    const telebirr = telebirrQrReference(s);
    return telebirr ? { method: "telebirr", reference: telebirr } : null;
  }
  const host = url.hostname.toLowerCase();
  // CBE: the new receipt link (mbreciept.cbe.com.et/<token>) or the old PDF link (apps.cbe.com.et:100/?id=FT…).
  if (host === "mbreciept.cbe.com.et" || host === "apps.cbe.com.et") return { method: "cbe", reference: s };
  // Bank of Abyssinia: a cs.bankofabyssinia.com slip link holding the FT reference (+ 5 digits).
  if (host === "bankofabyssinia.com" || host.endsWith(".bankofabyssinia.com")) {
    const values = [...url.searchParams.values(), ...url.pathname.split("/")];
    return values.some((v) => /^FT[A-Z0-9]{10}(\d{5})?$/i.test(v.trim())) ? { method: "boa", reference: s } : null;
  }
  // Awash: its QR code (and SMS) holds the receipt page's link, awashpay.awashbank.com:8225/<code>.
  if (host === "awashpay.awashbank.com") {
    const code = url.pathname.replace(/^\/+|\/+$/g, "");
    return /^[A-Za-z0-9-]{8,64}$/.test(code) ? { method: "awash", reference: `https://awashpay.awashbank.com:8225/${code}` } : null;
  }
  // Dashen: a receipt link, receipts.dashenbanksc.com/receipt/<reference>.
  if (host === "receipts.dashenbanksc.com") {
    const id = url.pathname.match(/^\/receipt\/([A-Za-z0-9]{10,40})\/?$/)?.[1];
    return id ? { method: "dashen", reference: id } : null;
  }
  // telebirr: transactioninfo.ethiotelecom.et/receipt/<transaction number>
  if (host === "transactioninfo.ethiotelecom.et") {
    const id = url.pathname.split("/").filter(Boolean).pop()?.toUpperCase() ?? "";
    return /^[A-Z0-9]{10,12}$/.test(id) ? { method: "telebirr", reference: id } : null;
  }
  return null;
}

/** CRC-16/CCITT-FALSE, as EMV payment QR codes use (field 63). */
function crc16(text: string): string {
  let c = 0xffff;
  for (let i = 0; i < text.length; i++) {
    c ^= text.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c.toString(16).toUpperCase().padStart(4, "0");
}

/** EMV-style fields: 2-character tag, 2-digit length, value. null if it doesn't split cleanly. */
function emvFields(s: string): Map<string, string> | null {
  const out = new Map<string, string>();
  let i = 0;
  while (i < s.length) {
    const tag = s.slice(i, i + 2);
    const len = s.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(len)) return null;
    const value = s.slice(i + 4, i + 4 + Number(len));
    if (value.length !== Number(len)) return null;
    out.set(tag, value);
    i += 4 + Number(len);
  }
  return out;
}

/**
 * The transaction number in the QR code on telebirr's receipt page. It isn't
 * a link: it's base64 of EMV-style fields ending in a checksum (63), and field
 * 81 holds "00", the length in hex, then the number as hex bytes. Checked on a
 * real receipt (2026-12-13): "ODAx…Qw==" → "8018…8124000A444b55…630479BC" →
 * "DKU5UV2WZP". Anything that doesn't fit exactly is null (the guest types it).
 */
export function telebirrQrReference(text: string): string | null {
  const candidates = [text.trim()];
  if (/^[A-Za-z0-9+/]+=*$/.test(text.trim())) {
    try {
      candidates.push(atob(text.trim()));
    } catch {
      // not base64
    }
  }
  for (const s of candidates) {
    if (!/^[0-9A-Za-z]+$/.test(s)) continue;
    const fields = emvFields(s);
    const crc = fields?.get("63");
    // The checksum must be the last field and match everything before it.
    if (!fields || !crc || !s.endsWith(`6304${crc}`) || crc16(s.slice(0, -4)) !== crc.toUpperCase()) continue;
    const m = fields.get("81")?.match(/^00([0-9A-Fa-f]{2})((?:[0-9A-Fa-f]{2})+)$/);
    if (!m || m[2].length !== parseInt(m[1], 16) * 2) continue;
    const id = m[2].replace(/../g, (h) => String.fromCharCode(parseInt(h, 16))).toUpperCase();
    if (/^[A-Z0-9]{10,12}$/.test(id)) return id;
  }
  return null;
}

/**
 * The FT reference in a decrypted Bank of Abyssinia QR code: "source account,
 * source name, ETB amount, reference, date, receiver's account, receiver's
 * name" (e.g. "--,--,ETB 22500.00,FT26345457BR,11/12/26 08:53,1*****57,NAME").
 */
export function boaQrReference(plain: string): string | null {
  const ref = plain.split(",")[3]?.trim().toUpperCase() ?? "";
  return /^FT[A-Z0-9]{10}$/.test(ref) ? ref : null;
}

// Bank of Abyssinia's receipt page (cs.bankofabyssinia.com/slip) encrypts its QR
// code with this fixed passphrase, which is in that page's public script:
// AES-256-CBC, key = PBKDF2-SHA1(passphrase, "salt", 10 000 rounds), fixed IV.
// It hides nothing; the server still looks the payment up with BOA.
const BOA_QR_PASSPHRASE = "ELqVy2g4pGWLUIKSa+1ijwpPy6eDxBFBLBPrJ24v/IA=";
const BOA_QR_IV = "1234567890123456";
let boaKey: Promise<CryptoKey> | null = null;

/** The reference in a Bank of Abyssinia receipt's QR code, or null when it isn't one. */
export async function readBoaQr(text: string): Promise<string | null> {
  const s = text.trim();
  // base64 of whole AES blocks
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(s) || s.length % 4 !== 0) return null;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null; // only on https (or localhost)
  try {
    const bytes = Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
    if (bytes.length < 16 || bytes.length % 16 !== 0) return null;
    const enc = new TextEncoder();
    boaKey ??= subtle
      .importKey("raw", enc.encode(BOA_QR_PASSPHRASE), "PBKDF2", false, ["deriveKey"])
      .then((base) =>
        subtle.deriveKey(
          { name: "PBKDF2", salt: enc.encode("salt"), iterations: 10_000, hash: "SHA-1" },
          base,
          { name: "AES-CBC", length: 256 },
          false,
          ["decrypt"],
        ),
      );
    const plain = await subtle.decrypt({ name: "AES-CBC", iv: enc.encode(BOA_QR_IV) }, await boaKey, bytes);
    return boaQrReference(new TextDecoder().decode(plain));
  } catch {
    // not encrypted with BOA's key
    return null;
  }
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
      if (!b.isValid) continue;
      const r = parseReceiptQr(b.text);
      if (r) return r;
      const boa = await readBoaQr(b.text);
      if (boa) return { method: "boa", reference: boa };
    }
  } catch {
    // reader failed to load or decode: fall back to typing
  }
  return null;
}
