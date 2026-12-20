import {
  cleanCashierId,
  cleanReceive,
  firstStart,
  owedByCashier,
  parseRecords,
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

  it("reads the typed amount", () => {
    expect(cleanReceive({ amount: "300,000" }).amount).toBe(300000);
    expect(cleanReceive({ amount: 0 }).amount).toBe(0);
    expect(() => cleanReceive({ amount: "" })).toThrow();
    expect(() => cleanReceive({ amount: -1 })).toThrow();
    expect(() => cleanReceive({ amount: "abc" })).toThrow();
    expect(() => cleanCashierId("x")).toThrow();
    expect(cleanCashierId("none")).toBe("none");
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
