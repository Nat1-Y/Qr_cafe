import { describe, expect, it } from "vitest";
import { makeStoreMatcher, nameForms, plainName } from "../lib/store-match";

const store = [
  { id: "1", name: "Special Beer" },
  { id: "2", name: "Jagermeister 1/2 Bottle" },
  { id: "3", name: "Coca Cola" },
  { id: "4", name: "Sprite" },
  { id: "5", name: "ጠላ" },
];
const find = (name: string) => makeStoreMatcher(store)(name)?.id;

describe("plainName / nameForms", () => {
  it("drops case and marks", () => {
    expect(plainName("  Special-Beer!! ")).toBe("special beer");
  });
  it("gives both languages of a two-language name", () => {
    expect(nameForms("ስፔሻል ቢራ (Special Beer)")).toEqual(
      expect.arrayContaining(["ስፔሻል ቢራ", "special beer"]),
    );
  });
});

describe("makeStoreMatcher", () => {
  it("matches the same name", () => {
    expect(find("Coca Cola")).toBe("3");
    expect(find("coca-cola")).toBe("3");
  });
  it("matches the English part of a two-language menu name", () => {
    expect(find("ስፔሻል ቢራ (Special Beer)")).toBe("1");
  });
  it("matches the Amharic part too", () => {
    expect(find("ጠላ (Tella)")).toBe("5");
  });
  it("matches a store name inside a longer menu name", () => {
    expect(find("Sprite Bottle")).toBe("4");
  });
  it("gives nothing for a general name that fits many items", () => {
    expect(find("ለስላሳ መጠጦች (Soft Drinks)")).toBeUndefined();
  });
  it("gives nothing when two store items fit", () => {
    const m = makeStoreMatcher([
      { id: "a", name: "Beer" },
      { id: "b", name: "Draft" },
    ]);
    expect(m("Beer Draft")).toBeUndefined();
  });
  it("gives nothing for an empty name", () => {
    expect(find("")).toBeUndefined();
  });
});
