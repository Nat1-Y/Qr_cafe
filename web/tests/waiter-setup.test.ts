import { describe, expect, it } from "vitest";
import { setupFromText, setupToText } from "../lib/waiter/setup-text";

const setup = {
  token: "a1".repeat(32),
  businessId: "11111111-2222-4333-8444-555555555555",
  branchId: "66666666-7777-4888-9999-aaaaaaaaaaaa",
};

describe("a waiter phone's saved set-up", () => {
  it("comes back the same", () => {
    expect(setupFromText(setupToText(setup))).toMatchObject(setup);
  });
  it("refuses anything else", () => {
    for (const bad of [null, "", "hello", setupToText(setup) + "x", setupToText({ ...setup, token: "short" })]) {
      expect(setupFromText(bad)).toBeNull();
    }
  });
});
