import { describe, expect, it } from "vitest";
import { parseReceiptText, telebirrOcrCandidates } from "@/lib/receipt-text";

describe("parseReceiptText", () => {
  it("reads the transaction number from a telebirr app screenshot", () => {
    const text = `
      Successful
      -5,131.00 (ETB)
      Transaction Time: 2026/12/19 21:25:34
      Transaction Type Transfer Money
      Transaction To Natnael
      Transaction Number: DLJ5SWML3T
      Service Fee: -8.00 ETB
    `;
    expect(parseReceiptText(text)).toEqual({ method: "telebirr", reference: "DLJ5SWML3T" });
  });

  it("reads the number from the browser OCR of a real telebirr screenshot", () => {
    const text = `
      Successful
      -5,131.00 ew
      Transaction Time 2026/12/19 21:25:34
      Transaction Type Transfer Money
      Transaction 1 Natnael
      lransaction Number DLJSSWML3T
      Saivice Fad -8.00 ETB
    `;
    expect(parseReceiptText(text)).toEqual({ method: "telebirr", reference: "DLJSSWML3T" });
    expect(telebirrOcrCandidates("DLJSSWML3T")).toContain("DLJ5SWML3T");
  });

  it("still reads the number when OCR misspells Number and 5 as S", () => {
    const text = `
      Successful
      -51 31 .00 ETB
      Transaction Time: 2026/12/19 21:25:34
      Transaction Type Transfer Money
      Transaction To Natnael
      Transaction Numbel DLJSSWML3T
    `;
    expect(parseReceiptText(text)).toEqual({ method: "telebirr", reference: "DLJSSWML3T" });
    expect(telebirrOcrCandidates("DLJSSWML3T")).toContain("DLJ5SWML3T");
  });

  it("includes the real number when OCR reads 5 as S5", () => {
    expect(telebirrOcrCandidates("DLJS5SWML3T")).toContain("DLJ5SWML3T");
    expect(telebirrOcrCandidates("DLJS5SWML3T").length).toBeLessThanOrEqual(32);
  });

  it("reads a CBE FT reference when the receipt names CBE", () => {
    expect(parseReceiptText("Commercial Bank of Ethiopia\nReference FT26345021D4")).toEqual({
      method: "cbe",
      reference: "FT26345021D4",
    });
  });

  it("reads a Bank of Abyssinia FT reference", () => {
    expect(parseReceiptText("Bank of Abyssinia\nFT26345457BR")).toEqual({
      method: "boa",
      reference: "FT26345457BR",
    });
  });

  it("ignores a screenshot with no bank and no number", () => {
    expect(parseReceiptText("Thank you for your order")).toBeNull();
  });
});
