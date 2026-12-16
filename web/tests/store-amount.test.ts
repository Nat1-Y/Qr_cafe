import { expect, test } from "vitest";
import { amountParts } from "@/components/store/store-theme";

const whisky = { unit: "bottle", base_unit: "shot", pieces_per_unit: 40 };

test("drinks kept by the shot show full bottles, then loose shots", () => {
  expect(amountParts(227, whisky)).toEqual([[5, "bottle"], [27, "shot"]]);
  expect(amountParts(80, whisky)).toEqual([[2, "bottle"]]);
});

test("less than one bottle is only shots, and other units stay as they are", () => {
  expect(amountParts(12, whisky)).toEqual([[12, "shot"]]);
  expect(amountParts(0, whisky)).toEqual([[0, "shot"]]);
  expect(amountParts(4, { unit: "kg", base_unit: "kg", pieces_per_unit: 1 })).toEqual([[4, "kg"]]);
});
