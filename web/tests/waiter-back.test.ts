import { beforeEach, describe, expect, it } from "vitest";
import { backFrom, doneAddingItems, forgetWaiter, readDraft, rememberScreen, saveDraft } from "../lib/waiter/memory";

beforeEach(forgetWaiter);

describe("the waiter's Back button", () => {
  it("goes from Home to the order screen", () => {
    expect(backFrom("/waiter")).toBe("/waiter/create-order");
  });
  it("goes from other pages to where they were opened", () => {
    rememberScreen("/waiter/create-order");
    rememberScreen("/waiter/order-history");
    expect(backFrom("/waiter/order-history")).toBe("/waiter/create-order");
    rememberScreen("/waiter");
    rememberScreen("/waiter/wallet");
    expect(backFrom("/waiter/wallet")).toBe("/waiter");
  });
  it("comes back to the order that items were being added to, until they are sent", () => {
    rememberScreen("/waiter/create-order?orderId=7");
    rememberScreen("/waiter");
    expect(backFrom("/waiter")).toBe("/waiter/create-order?orderId=7");
    rememberScreen("/waiter/create-order?orderId=7");
    doneAddingItems();
    expect(backFrom("/waiter/order-history")).toBe("/waiter");
    expect(backFrom("/waiter")).toBe("/waiter/create-order");
  });
});

describe("an order not sent yet", () => {
  const draft = { orderItems: [{ id: 1 }], notes: "", selectedTable: "4" };
  it("is kept for that waiter only, and forgotten at sign-out", () => {
    saveDraft("abebe", null, draft);
    expect(readDraft("abebe", null)).toEqual(draft);
    expect(readDraft("hana", null)).toBeNull();
    expect(readDraft("abebe", "7")).toBeNull();
    forgetWaiter();
    expect(readDraft("abebe", null)).toBeNull();
  });
  it("is gone once the order is emptied", () => {
    saveDraft("abebe", null, draft);
    saveDraft("abebe", null, { orderItems: [], notes: "", selectedTable: "" });
    expect(readDraft("abebe", null)).toBeNull();
  });
});
