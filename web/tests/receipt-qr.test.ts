import { describe, expect, it } from "vitest";
import { boaQrReference, parseReceiptQr, readBoaQr, telebirrQrReference } from "@/lib/receipt-qr";

describe("parseReceiptQr", () => {
  it("reads a CBE mobile banking receipt link", () => {
    const link = "https://mbreciept.cbe.com.et/v2-hfHCxOA9ZnlnhrsYRYrQ";
    expect(parseReceiptQr(link)).toEqual({ method: "cbe", reference: link });
  });

  it("reads an old CBE PDF receipt link", () => {
    const link = "https://apps.cbe.com.et:100/?id=FT26345021D477331902";
    expect(parseReceiptQr(link)).toEqual({ method: "cbe", reference: link });
  });

  it("takes the transaction number from a telebirr receipt link", () => {
    expect(parseReceiptQr("https://transactioninfo.ethiotelecom.et/receipt/chu8kx3a1b")).toEqual({
      method: "telebirr",
      reference: "CHU8KX3A1B",
    });
  });

  it("takes the transaction number from the QR code on telebirr's receipt page", () => {
    // Read off a real receipt's QR code (2026-12-13).
    const real = "ODAxODAwMDIwNjAxMDI5MTAyMDEzMTgxMjQwMDBBNDQ0YjU1MzU1NTU2MzI1NzVhNTA2MzA0NzlCQw==";
    expect(parseReceiptQr(real)).toEqual({ method: "telebirr", reference: "DKU5UV2WZP" });
    expect(telebirrQrReference(atob(real))).toBe("DKU5UV2WZP");
  });

  it("ignores a telebirr-looking code whose checksum is wrong", () => {
    const tampered = "80180002060102910201318124000A444b5535555632575a50630479BD";
    expect(telebirrQrReference(tampered)).toBeNull();
    expect(telebirrQrReference(btoa(tampered))).toBeNull();
    expect(telebirrQrReference("hello")).toBeNull();
  });

  it("decrypts the QR code on Bank of Abyssinia's receipt page", async () => {
    // Read off a real receipt's QR code (2026-12-14).
    const real = "VHqc3fATc7swLJeRbOJbWSyL1/iLcWNBy+zV87IOCWBf03VF5GQFaL2svpk66KwDHh9w3F3A/oGYEbKQ60WtxvPAeKrv4JZRaR6CB0uTiJ0=";
    expect(await readBoaQr(real)).toBe("FT26345457BR");
    expect(boaQrReference("--,--,ETB 22500.00,FT26345457BR,11/12/26 08:53,1*****57,YODAHE TESHOME ASSEFA")).toBe("FT26345457BR");
  });

  it("ignores codes that aren't Bank of Abyssinia's", async () => {
    // telebirr's code is base64 too, but not encrypted with BOA's key.
    expect(await readBoaQr("ODAxODAwMDIwNjAxMDI5MTAyMDEzMTgxMjQwMDBBNDQ0YjU1MzU1NTU2MzI1NzVhNTA2MzA0NzlCQw==")).toBeNull();
    expect(await readBoaQr("AAAAAAAAAAAAAAAAAAAAAA==")).toBeNull();
    expect(await readBoaQr("hello")).toBeNull();
    expect(boaQrReference("a,b,c,not-a-ref,d")).toBeNull();
  });

  it("reads an Awash receipt link (its QR code and SMS hold it)", () => {
    const link = "https://awashpay.awashbank.com:8225/-2KL7HM344O-6QGJAP";
    expect(parseReceiptQr(link)).toEqual({ method: "awash", reference: link });
    expect(parseReceiptQr("https://awashpay.awashbank.com/-2KL7HM344O-6QGJAP")).toEqual({ method: "awash", reference: link });
    expect(parseReceiptQr("https://awashpay.awashbank.com:8225/awashbirrpro/receipts/x.png")).toBeNull();
  });

  it("knows a Dashen receipt from its code, and reads Dashen's receipt link", () => {
    // Read off a real receipt's QR code (2026-12-14): Dashen's app opens it, we can't.
    expect(parseReceiptQr("superappreceipt_979a6542b99816c38abdf211f3ea4039.edef8861a7497da775a80b97ca8cb427")).toEqual({
      method: "dashen",
      reference: "",
    });
    expect(parseReceiptQr("https://receipts.dashenbanksc.com/receipt/173WDTS2631301Yz")).toEqual({ method: "dashen", reference: "173WDTS2631301Yz" });
    expect(parseReceiptQr("https://receipts.dashenbanksc.com/other/173WDTS2631301Yz")).toBeNull();
  });

  it("reads a Bank of Abyssinia slip link", () => {
    const link = "https://cs.bankofabyssinia.com/slip/?trx=FT26344ABC1234567";
    expect(parseReceiptQr(link)).toEqual({ method: "boa", reference: link });
    expect(parseReceiptQr("https://cs.bankofabyssinia.com/slip/?trx=nothing")).toBeNull();
  });

  it("ignores anything that isn't a bank receipt", () => {
    expect(parseReceiptQr("https://example.com/receipt/CHU8KX3A1B")).toBeNull();
    expect(parseReceiptQr("https://mbreciept.cbe.com.et.evil.example/x")).toBeNull();
    expect(parseReceiptQr("FT26345021D4")).toBeNull();
    expect(parseReceiptQr("https://transactioninfo.ethiotelecom.et/receipt/short")).toBeNull();
  });
});
