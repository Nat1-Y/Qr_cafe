import { describe, expect, it } from "vitest";
import {
  displayStatus,
  formatETB,
  humanize,
  orderPlaceLabel,
  statusBadgeVariant,
} from "@/lib/format";

describe("formatETB", () => {
  it("shows whole birr without cents and fractions with two", () => {
    expect(formatETB(18420)).toBe("18,420 ETB");
    expect(formatETB("517.5")).toBe("517.50 ETB");
    expect(formatETB(12.345)).toBe("12.35 ETB");
  });
  it("shows 0 for missing or bad amounts", () => {
    expect(formatETB(null)).toBe("0 ETB");
    expect(formatETB(undefined)).toBe("0 ETB");
    expect(formatETB("abc")).toBe("0 ETB");
  });
});

describe("humanize", () => {
  it("uses the plain label for known keys", () => {
    expect(humanize("dine_in")).toBe("Dine-in");
    expect(humanize("CBE_BIRR")).toBe("CBE Birr");
    expect(humanize("pos")).toBe("Card machine");
    expect(humanize("admin.sign_in")).toBe("Platform admin signed in");
  });
  it("tidies unknown keys and shows a dash for empty", () => {
    expect(humanize("some_new_thing")).toBe("Some new thing");
    expect(humanize("")).toBe("—");
    expect(humanize(null)).toBe("—");
  });
});

describe("orderPlaceLabel", () => {
  it("never calls a no-table order Takeaway", () => {
    expect(orderPlaceLabel({ table_number: 4 })).toBe("Table 4");
    expect(orderPlaceLabel({ meta: { no_table: true } })).toBe("No table");
    expect(orderPlaceLabel({})).toBe("Takeaway");
  });
});

describe("displayStatus", () => {
  it.each([
    ["cancelled", "deleted", "destructive"],
    ["voided", "deleted", "destructive"],
    ["PAID", "paid", "success"],
    ["completed", "paid", "success"],
    ["served", "done", "success"],
    ["pending", "pending", "warning"],
    [null, "pending", "warning"],
  ] as const)("%s → %s", (raw, shown, badge) => {
    expect(displayStatus(raw)).toBe(shown);
    expect(statusBadgeVariant(raw)).toBe(badge);
  });
});
