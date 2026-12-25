import {
  cleanScreens,
  countItems,
  modeOf,
  nextMark,
  parseScreens,
  screenView,
  screensFor,
  serializeScreens,
  tabletSections,
  withSince,
  withSpellings,
  type ScreenOrderRow,
} from "../src/modules/screens/screen-rules";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

const row = (over: Partial<ScreenOrderRow> = {}): ScreenOrderRow => ({
  id: "o1",
  order_number: 7,
  table_number: 4,
  type: "dine_in",
  source: "waiter",
  notes: null,
  status: "pending",
  meta: {},
  created_at: "2026-12-18T10:00:00.000Z",
  waiter_name: "Abel",
  items: [
    { id: "i1", menu_item_id: "tibs", name: "Tibs", quantity: 2, note: "no pepper", section: "Kitchen", created_at: "2026-12-18T10:00:00.000Z" },
    { id: "i2", menu_item_id: "beer", name: "Beer", quantity: 1, note: null, section: "bar_1", created_at: "2026-12-18T10:00:00.000Z" },
  ],
  ...over,
});

const shiro = { id: "i3", menu_item_id: "shiro", name: "Shiro", quantity: 1, note: null, section: "kitchen", created_at: null };

const kitchen = { id: "k1", sections: ["kitchen"] };

describe("order tablets: rules", () => {
  it("is printer unless the business was set to tablet", () => {
    expect(modeOf(null)).toBe("printer");
    expect(modeOf({ order_screen: "tablet" })).toBe("tablet");
    expect(modeOf({ order_screen: "x" })).toBe("printer");
  });

  it("cleans the owner's list", () => {
    let n = 0;
    const list = cleanScreens(
      { screens: [{ name: " Kitchen ", sections: ["Kitchen", "kitchen"], people: [A] }, { id: "bar", name: "Bar", sections: ["Bar 1"] }] },
      new Set([A, B]),
      () => `new${++n}`,
    );
    expect(list).toEqual([
      { id: "new1", name: "Kitchen", sections: ["kitchen"], people: [A] },
      { id: "bar", name: "Bar", sections: ["bar-1"], people: [] },
    ]);
    expect(parseScreens(serializeScreens(list))).toEqual(list);
  });

  it("keeps how long a new order stays (only the offered choices)", () => {
    const list = cleanScreens(
      { screens: [{ name: "K", sections: ["a"], hide_after: 30 }, { name: "B", sections: ["b"], hide_after: 7 }] },
      new Set(),
      () => "x" + Math.random().toString(36).slice(2, 6),
    );
    expect(list[0].hide_after).toBe(30);
    expect(list[1].hide_after).toBeUndefined();
    expect(parseScreens(serializeScreens(list))[0].hide_after).toBe(30);
  });

  it("matches items by the section's slug or its name, like the Menu page", () => {
    // The owner picked "bar2" (slug of the menu section named "Bar 2"); items hold the name.
    const [bar] = withSpellings(
      [{ id: "b", name: "Bar", sections: ["bar2"], people: [] }],
      [{ slug: "bar2", name: "Bar 2" }, { slug: "kitchen", name: "Food" }],
    );
    const order = row({
      items: [
        { id: "i1", menu_item_id: "beer", name: "Beer", quantity: 1, note: null, section: "Bar 2", created_at: null },
        { id: "i2", menu_item_id: "tibs", name: "Tibs", quantity: 1, note: null, section: "kitchen", created_at: null },
      ],
    });
    expect(screenView(order, bar)?.items.map((i) => i.name)).toEqual(["Beer"]);
    expect(screensFor([bar], ["Bar 2"])).toHaveLength(1);
    expect(tabletSections([bar])).toEqual(["bar2", "bar-2"]);
  });

  it("refuses bad lists", () => {
    const ok = new Set([A]);
    const id = () => "x";
    expect(() => cleanScreens({ screens: [{ name: "", sections: ["a"] }] }, ok, id)).toThrow("name");
    expect(() => cleanScreens({ screens: [{ name: "K", sections: [] }] }, ok, id)).toThrow("menu section");
    expect(() => cleanScreens({ screens: [{ name: "K", sections: ["a"], people: [B] }] }, ok, id)).toThrow("Tablet staff");
    expect(() =>
      cleanScreens({ screens: [{ name: "K", sections: ["a"], people: [A] }, { name: "L", sections: ["b"], people: [A] }] }, ok, id),
    ).toThrow("one tablet");
    expect(() => cleanScreens({ screens: [{ name: "K", sections: ["a"] }, { name: "k", sections: ["b"] }] }, ok, id)).toThrow("same name");
  });

  it("shows a tablet only its own sections' items", () => {
    const v = screenView(row(), kitchen)!;
    expect(v.status).toBe("new");
    expect(v.items.map((i) => i.name)).toEqual(["Tibs"]);
    expect(screenView(row(), { id: "c", sections: ["coffee"] })).toBeNull();
    expect(screenView(row({ status: "cancelled" }), kitchen)).toBeNull();
  });

  const meta = (mark: unknown, more: object = {}) => ({ ...more, screens: { k1: mark } });
  const T = (hm: string) => new Date(`2026-12-18T${hm}:00.000Z`);
  const lines = (r: ScreenOrderRow) => screenView(r, kitchen)!.items.map((i) => [i.name, i.quantity, i.added, i.done]);

  it("goes new → cooking → ready, and back to new when a new dish comes", () => {
    const v = screenView(row(), kitchen)!;
    const cooking = nextMark(null, "cooking", v, T("10:01"))!;
    const c = screenView(row({ meta: meta(cooking) }), kitchen)!;
    expect(c.status).toBe("cooking");

    const ready = nextMark(cooking, "ready", c, T("10:10"))!;
    expect(ready.started_at).toBe(cooking.started_at);
    const r = row({ meta: meta(ready) });
    expect(screenView(r, kitchen)!.status).toBe("ready");

    r.items.push(shiro);
    expect(screenView(r, kitchen)!.status).toBe("new");
    expect(lines(r)).toEqual([["Shiro", 1, true, false], ["Tibs", 2, false, true]]);
  });

  it("one more of the same dish after Ready is new, though the row is the same", () => {
    const ready = nextMark(null, "ready", screenView(row(), kitchen)!, T("10:10"));
    const r = row({ meta: meta(ready) });
    r.items[0].quantity = 3;
    expect(screenView(r, kitchen)!.status).toBe("new");
    expect(lines(r)).toEqual([["Tibs", 1, true, false], ["Tibs", 2, false, true]]);
    // Start keeps what is made; Ready finishes it; Undo goes back one step only.
    const start = nextMark(ready, "cooking", screenView(r, kitchen)!, T("10:20"));
    r.meta = meta(start);
    expect(screenView(r, kitchen)!.status).toBe("cooking");
    expect(lines(r)).toEqual([["Tibs", 1, false, false], ["Tibs", 2, false, true]]);
    const ready2 = nextMark(start, "ready", screenView(r, kitchen)!, T("10:25"));
    r.meta = meta(ready2);
    expect(screenView(r, kitchen)!.status).toBe("ready");
    const undo = nextMark(ready2, "new", screenView(r, kitchen)!, T("10:26"));
    r.meta = meta(undo);
    expect(screenView(r, kitchen)!.status).toBe("new");
    expect(lines(r)).toEqual([["Tibs", 1, true, false], ["Tibs", 2, false, true]]);
  });

  it("more of the same dish nobody tapped yet has its own time and is marked added", () => {
    const at = "2026-12-18T10:40:00.000Z";
    const r = row({ additions: [{ at, items: [{ menu_item_id: "tibs", note: "no pepper", quantity: 1 }] }] });
    r.items[0].quantity = 3;
    const parts = () => screenView(r, kitchen)!.items.map((i) => [i.quantity, i.created_at, i.added, i.done]);
    expect(parts()).toEqual([[2, "2026-12-18T10:00:00.000Z", false, false], [1, at, true, false]]);
    expect(new Set(screenView(r, kitchen)!.items.map((i) => i.id)).size).toBe(2);
    // Ready takes all of it; edited down, never more than is on the order.
    const ready = nextMark(null, "ready", screenView(r, kitchen)!, T("10:41"));
    r.meta = meta(ready);
    expect(screenView(r, kitchen)!.status).toBe("ready");
    r.meta = {};
    r.items[0].quantity = 1;
    expect(parts()).toEqual([[1, at, true, false]]);
  });

  it("an edited order (new row ids) stays ready", () => {
    const ready = nextMark(null, "ready", screenView(row(), kitchen)!, T("10:10"));
    const r = row({ meta: meta(ready) });
    r.items[0].id = "another";
    expect(screenView(r, kitchen)!.status).toBe("ready");
  });

  it("marks items added while cooking, also more of the same", () => {
    const cooking = nextMark(null, "cooking", screenView(row(), kitchen)!, T("10:05"));
    const r = row({ meta: meta(cooking) });
    r.items[0].quantity = 3;
    r.items.push(shiro);
    expect(screenView(r, kitchen)!.status).toBe("cooking");
    expect(lines(r)).toEqual([["Tibs", 2, false, false], ["Tibs", 1, true, false], ["Shiro", 1, true, false]]);
  });

  it("Ready counts only what was on the card, even when the tap arrives late", () => {
    const r = row();
    const saw = Object.fromEntries(screenView(r, kitchen)!.items.map((i) => [i.key, i.quantity]));
    r.items.push(shiro); // came in after the tap
    r.meta = meta(nextMark(null, "ready", screenView(r, kitchen)!, T("10:30"), saw));
    expect(screenView(r, kitchen)!.status).toBe("new");
    expect(lines(r)).toEqual([["Shiro", 1, true, false], ["Tibs", 2, false, true]]);
  });

  it("undo while making goes back to new; undo twice changes nothing", () => {
    const cooking = nextMark(null, "cooking", screenView(row(), kitchen)!, T("10:05"));
    expect(nextMark(cooking, "new", screenView(row({ meta: meta(cooking) }), kitchen)!, T("10:06"))).toBeNull();
    expect(nextMark(null, "new", screenView(row(), kitchen)!, T("10:06"))).toBeNull();
  });

  it("hides a QR order until a cashier accepts it", () => {
    expect(screenView(row({ meta: { awaiting_accept: true } }), kitchen)).toBeNull();
  });

  it("does not ask again for food the till printed on paper", () => {
    const paper = countItems([{ menu_item_id: "tibs", note: "no pepper", quantity: 2 }]);
    const r = row({ meta: { on_paper: paper } });
    expect(screenView(r, kitchen)).toBeNull();
    r.items.push(shiro);
    expect(screenView(r, kitchen)!.status).toBe("new");
    expect(lines(r)).toEqual([["Shiro", 1, true, false], ["Tibs", 2, false, true]]);
    // Made on the tablet first, then one more on paper.
    const ready = nextMark(null, "ready", screenView(row(), kitchen)!, T("10:10"));
    const r2 = row({ meta: meta(ready, { on_paper: countItems([{ menu_item_id: "tibs", note: "no pepper", quantity: 1 }]) }) });
    r2.items[0].quantity = 3;
    expect(screenView(r2, kitchen)!.status).toBe("ready");
  });

  it("a new tablet does not show orders from before it", () => {
    const next = [{ id: "k1", name: "K", sections: ["kitchen", "grill"], people: [] }];
    const [made] = withSince(next, [], T("10:30"));
    expect(screenView(row(), made)).toBeNull();
    expect(screenView(row({ created_at: "2026-12-18T10:31:00.000Z" }), made)).not.toBeNull();
    // Saving again keeps the time.
    expect(withSince(next, [made], T("12:00"))[0].since).toEqual(made.since);
    // A section moved from another tablet brings its last half hour.
    const [moved] = withSince([{ id: "k2", name: "K2", sections: ["kitchen"], people: [] }], [made], T("10:20"));
    expect(screenView(row(), moved)).not.toBeNull();
  });

  it("knows the place: table, no table or takeaway", () => {
    expect(screenView(row({ table_number: null, meta: { no_table: true } }), kitchen)!.no_table).toBe(true);
    expect(screenView(row({ table_number: null }), kitchen)!.takeaway).toBe(true);
    expect(screenView(row(), kitchen)!.takeaway).toBe(false);
  });

  it("lists the sections the till must not print, and which tablets an order reaches", () => {
    const screens = [
      { id: "k", name: "Kitchen", sections: ["kitchen", "grill"], people: [A] },
      { id: "b", name: "Bar", sections: ["bar-1"], people: [] },
    ];
    expect(tabletSections(screens)).toEqual(["kitchen", "grill", "bar-1"]);
    expect(screensFor(screens, ["Grill"]).map((s) => s.id)).toEqual(["k"]);
    expect(screensFor(screens, ["coffee"])).toEqual([]);
  });
});
