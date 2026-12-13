import { describe, expect, it } from "vitest";
import { parseReceiptQr } from "@/lib/receipt-qr";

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
