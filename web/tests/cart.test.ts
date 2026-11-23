import { describe, expect, it } from "vitest";
import {
  MAX_LINE_QTY,
  addToCart,
  buildWaiterOrderLines,
  cartCount,
  cartTotal,
  lineKey,
  removeLine,
  setLineNote,
  setLineQuantity,
  waiterCartTotal,
  type CartLine,
} from "@/lib/ordering/cart";

const tea = { menu_item_id: "tea", name: "Tea", unit_price: 30, main_category: "barista" };
const sega = { menu_item_id: "sega", name: "Sega", unit_price: 450, main_category: "kitchen" };

describe("guest cart", () => {
  it("merges the same item with the same note into one line", () => {
    let cart: CartLine[] = [];
    cart = addToCart(cart, tea, 1, "no sugar");
    cart = addToCart(cart, tea, 2, "  No Sugar ");
    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(3);
    expect(cart[0].note).toBe("no sugar");
  });

  it("keeps the same item with a different note as its own line", () => {
    const cart = addToCart(addToCart([], tea, 1, "no sugar"), tea, 1, "");
    expect(cart).toHaveLength(2);
  });

  it("never goes above the line limit", () => {
    const cart = addToCart(addToCart([], tea, 40), tea, 40);
    expect(cart[0].quantity).toBe(MAX_LINE_QTY);
    expect(setLineQuantity(cart, cart[0].key, 999)[0].quantity).toBe(MAX_LINE_QTY);
  });

  it("removes a line when its quantity goes to zero", () => {
    const cart = addToCart([], tea);
    expect(setLineQuantity(cart, cart[0].key, 0)).toEqual([]);
    expect(removeLine(cart, cart[0].key)).toEqual([]);
  });

  it("does not change the cart it was given", () => {
    const cart = addToCart([], tea);
    const before = JSON.stringify(cart);
    addToCart(cart, tea);
    setLineQuantity(cart, cart[0].key, 5);
    expect(JSON.stringify(cart)).toBe(before);
  });

  it("merges lines when a note change makes them the same", () => {
    let cart = addToCart(addToCart([], tea, 1, "hot"), tea, 2, "");
    cart = setLineNote(cart, lineKey("tea", ""), "hot");
    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(3);
  });

  it("counts and totals the cart", () => {
    const cart = addToCart(addToCart([], tea, 2), sega, 1);
    expect(cartCount(cart)).toBe(3);
    expect(cartTotal(cart)).toBe(510);
  });
});

describe("waiter cart", () => {
  const items = [
    { menu_item_id: 1, menu_item_name: "Macchiato", price: "45.50", quantity: "2", main_category: "barista", note: " hot " },
    { menu_item_id: 2, menu_item_name: "Tibs", price: "300", quantity: 1, main_category: "kitchen" },
  ];

  it("shows the total as a 2-decimal string", () => {
    expect(waiterCartTotal(items)).toBe("391.00");
    expect(waiterCartTotal([])).toBe("0.00");
  });

  it("builds order lines with item type and trimmed notes", () => {
    const lines = buildWaiterOrderLines(items);
    expect(lines[0]).toMatchObject({ quantity: 2, unit_price: 45.5, subtotal: 91, item_type: "beverage", note: "hot" });
    expect(lines[1]).toMatchObject({ quantity: 1, unit_price: 300, item_type: "food", note: undefined });
  });

  it("sends barista as the section when none is set", () => {
    const [line] = buildWaiterOrderLines([{ menu_item_id: 3, menu_item_name: "X", price: 10, quantity: 1 }]);
    expect(line.main_category).toBe("barista");
  });
});
