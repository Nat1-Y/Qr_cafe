import {
  cleanCashierId,
  cleanReceive,
  firstStart,
  owedByCashier,
  parseEdits,
  parseRecords,
  serializeEdits,
  parseSwitch,
  switchIsOn,
  type CashRecord,
} from "../src/modules/cash-in/cash-in-rules";

const rec = (cashier_id: string, system_cash: number, received = system_cash): CashRecord => ({
  id: `${cashier_id}-${system_cash}`,
  cashier_id,
  cashier_name: null,
  system_cash,
  received,
  bono: null,
  bonos: [],
  at: new Date().toISOString(),
  by_id: null,
  by_name: null,
  note: null,
});

describe("cash in rules", () => {
  it("cash to hand over = taken − system amount already handed over", () => {
    const taken = new Map([
      ["a", 340],
      ["b", 120],
    ]);
    // a handed over 300 (only 290 counted: the shortage is not carried on).
    const owed = owedByCashier(taken, [rec("a", 300, 290)]);
    expect(owed.get("a")).toBe(40);
    expect(owed.get("b")).toBe(120);
  });

  it("an order cancelled after a handover lowers the next one", () => {
    const owed = owedByCashier(new Map([["a", 250]]), [rec("a", 300)]);
    expect(owed.get("a")).toBe(-50);
  });

  it("reads the typed bono and amount", () => {
    expect(cleanReceive({ bono: "310", amount: "300,000" })).toEqual({ bono: 310, bonos: [], amount: 300000, note: null });
    expect(cleanReceive({ bono: 0, amount: 0 }).amount).toBe(0);
    expect(cleanReceive({ amount: 300 }).bono).toBeNull();
    expect(() => cleanReceive({ bono: 1, amount: "" })).toThrow();
    expect(() => cleanReceive({ bono: 1, amount: -1 })).toThrow();
    expect(() => cleanReceive({ bono: 1, amount: "abc" })).toThrow();
    expect(() => cleanCashierId("x")).toThrow();
    expect(cleanCashierId("none")).toBe("none");
  });

  it("reads the bono lines: name, how many, birr (birr may be empty)", () => {
    const got = cleanReceive({
      amount: "500",
      bonos: [
        { name: " 1 kilo ", count: "12", amount: "3,000" },
        { name: "Tibs", count: 5, amount: "" },
        { name: "", count: "", amount: "" },
      ],
    });
    expect(got.bonos).toEqual([
      { name: "1 kilo", count: 12, amount: 3000 },
      { name: "Tibs", count: 5, amount: null },
    ]);
    expect(got.bono).toBe(3000);
    expect(cleanReceive({ amount: 1, bonos: [{ name: "Tibs", count: 2 }] }).bono).toBeNull();
    expect(cleanReceive({ amount: 1, bonos: [] }).bono).toBeNull();
    expect(() => cleanReceive({ amount: 1, bonos: [{ name: "Tibs" }] })).toThrow("Write how many were sold for each bono.");
    expect(() => cleanReceive({ amount: 1, bonos: [{ name: "Tibs", count: 1.5 }] })).toThrow();
    expect(() => cleanReceive({ amount: 1, bonos: [{ count: 3 }] })).toThrow("Write the name of each bono.");
    expect(() => cleanReceive({ amount: 1, bonos: [{ name: "Tibs", count: 1, amount: "x" }] })).toThrow();
    // Old handovers without lines still read.
    expect(parseRecords(JSON.stringify([{ id: "x", cashier_id: "none", at: new Date().toISOString() }]))[0].bonos).toEqual([]);
  });

  it("keeps what each expense was before a change, and skips broken rows", () => {
    const raw = serializeEdits([
      { expense_id: "e1", at: "2026-12-22T10:00:00.000Z", by_name: "Kebede", old_what: "Nails", old_amount: 45.5 },
    ]);
    expect(parseEdits(raw)).toEqual([
      { expense_id: "e1", at: "2026-12-22T10:00:00.000Z", by_name: "Kebede", old_what: "Nails", old_amount: 45.5 },
    ]);
    expect(parseEdits(JSON.stringify([{ at: "x" }, null]))).toEqual([]);
    expect(parseEdits("not json")).toEqual([]);
  });

  it("the switch goes off by itself after 12 hours", () => {
    const now = new Date("2026-12-18T21:00:00Z");
    expect(switchIsOn(parseSwitch(JSON.stringify({ on_at: "2026-12-18T19:00:00Z" })), now)).toBe(true);
    expect(switchIsOn(parseSwitch(JSON.stringify({ on_at: "2026-12-18T08:00:00Z" })), now)).toBe(false);
    expect(switchIsOn(parseSwitch("not json"), now)).toBe(false);
  });

  it("first start: the working day, even after midnight", () => {
    const day = (d: Date) => d.toISOString().slice(0, 10);
    const start = (s: string) => new Date(`${s}T00:00:00Z`);
    expect(firstStart(new Date("2026-12-18T22:00:00Z"), day, start)).toBe("2026-12-18T00:00:00.000Z");
    expect(firstStart(new Date("2026-12-19T00:30:00Z"), day, start)).toBe("2026-12-18T00:00:00.000Z");
  });

  it("drops broken records", () => {
    expect(parseRecords(JSON.stringify([{ id: 1 }, rec("a", 5)])).length).toBe(1);
    expect(parseRecords("[")).toEqual([]);
  });
});
