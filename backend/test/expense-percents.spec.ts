// Cost percents and daily profit: rules that need no database.
import {
  DEFAULT_RULES,
  cleanRules,
  dayProfit,
  daysBetween,
  parseStore,
  rulesForDay,
  sumDays,
  totalPercent,
  withNewRules,
} from "../src/modules/expenses/expense-percents";

describe("starting list", () => {
  it("is the owner's list: 28% in all", () => {
    expect(DEFAULT_RULES.map((r) => r.percent)).toEqual([5, 15, 2, 1, 2, 3]);
    expect(totalPercent(DEFAULT_RULES)).toBe(28);
  });

  it("is used when nothing is saved or the saved value is broken", () => {
    expect(rulesForDay(parseStore(null), "2026-12-09")).toEqual(DEFAULT_RULES);
    expect(rulesForDay(parseStore("not json"), "2026-12-09")).toEqual(DEFAULT_RULES);
    expect(rulesForDay(parseStore('{"versions":[]}'), "2026-12-09")).toEqual(DEFAULT_RULES);
  });
});

describe("the picture's example: 100,000 birr of sales", () => {
  const d = dayProfit("2026-12-09", 100_000, 40, 0, 0, DEFAULT_RULES);

  it("takes each percent from the sales", () => {
    expect(d.costs.map((c) => [c.name, c.amount])).toEqual([
      ["Rent", 5000],
      ["Salaries", 15000],
      ["Power and water", 2000],
      ["Bank", 1000],
      ["Repairs", 2000],
      ["Other", 3000],
    ]);
    expect(d.percent_costs).toBe(28_000);
  });

  it("leaves 72,000 profit", () => {
    expect(d.profit).toBe(72_000);
  });

  it("also takes off expenses written down by hand", () => {
    expect(dayProfit("2026-12-09", 100_000, 40, 0, 1_500, DEFAULT_RULES).profit).toBe(70_500);
  });

  it("rounds to cents", () => {
    const x = dayProfit("2026-12-09", 333.33, 1, 0, 0, [{ id: "a", name: "A", percent: 12.5 }]);
    expect(x.costs[0].amount).toBe(41.67);
    expect(x.profit).toBe(291.66);
  });
});

describe("checking what the owner typed", () => {
  it("cleans names and keeps ids", () => {
    const rules = cleanRules([
      { id: "rent", name: "  Rent  ", percent: "5" },
      { name: "Tea  boy", percent: 1.234 },
    ]);
    expect(rules).toEqual([
      { id: "rent", name: "Rent", percent: 5 },
      { id: "tea-boy", name: "Tea boy", percent: 1.23 },
    ]);
  });

  it("allows Amharic names", () => {
    expect(cleanRules([{ name: "ኪራይ", percent: 5 }])[0]).toMatchObject({ name: "ኪራይ", percent: 5 });
  });

  it("allows an empty list", () => {
    expect(cleanRules([])).toEqual([]);
  });

  it.each([
    [[{ name: "", percent: 1 }], "needs a name"],
    [[{ name: "Rent", percent: "" }], "Enter a percent"],
    [[{ name: "Rent", percent: -1 }], "from 0 to 100"],
    [[{ name: "Rent", percent: 101 }], "from 0 to 100"],
    [[{ name: "Rent", percent: 60 }, { name: "rent", percent: 1 }], "two times"],
    [[{ name: "A", percent: 60 }, { name: "B", percent: 41 }], "more than 100%"],
    ["nope", "list of costs"],
  ])("refuses bad input %#", (input, message) => {
    expect(() => cleanRules(input)).toThrow(message as string);
  });
});

describe("a change counts from the day it is saved", () => {
  const newRules = [{ id: "rent", name: "Rent", percent: 10 }];

  it("past days keep the starting list", () => {
    const store = withNewRules(parseStore(null), "2026-12-09", newRules);
    expect(rulesForDay(store, "2026-12-08")).toEqual(DEFAULT_RULES);
    expect(rulesForDay(store, "2026-12-09")).toEqual(newRules);
    expect(rulesForDay(store, "2027-01-01")).toEqual(newRules);
  });

  it("a second save the same day replaces that day's list", () => {
    let store = withNewRules(parseStore(null), "2026-12-09", newRules);
    store = withNewRules(store, "2026-12-09", [{ id: "rent", name: "Rent", percent: 7 }]);
    expect(store.versions).toHaveLength(2);
    expect(rulesForDay(store, "2026-12-09")[0].percent).toBe(7);
  });

  it("survives a save and read back", () => {
    const store = withNewRules(parseStore(null), "2026-12-09", newRules);
    const back = parseStore(JSON.stringify(store));
    expect(rulesForDay(back, "2026-12-01")).toEqual(DEFAULT_RULES);
    expect(rulesForDay(back, "2026-12-10")).toEqual(newRules);
  });
});

describe("adding up days", () => {
  it("lists every day, month ends and leap days too", () => {
    expect(daysBetween("2028-02-27", "2028-03-01")).toEqual(["2028-02-27", "2028-02-28", "2028-02-29", "2028-03-01"]);
    expect(daysBetween("2026-12-09", "2026-12-09")).toEqual(["2026-12-09"]);
  });

  it("joins cost lines and finds the best day", () => {
    const days = [
      dayProfit("2026-12-07", 0, 0, 0, 0, DEFAULT_RULES),
      dayProfit("2026-12-08", 10_000, 5, 200, 0, DEFAULT_RULES),
      dayProfit("2026-12-09", 20_000, 9, 0, 1_000, [{ id: "rent", name: "Rent", percent: 10 }]),
    ];
    const t = sumDays(days);
    expect(t.sales).toBe(30_000);
    expect(t.orders).toBe(14);
    expect(t.unpaid).toBe(200);
    expect(t.costs.find((c) => c.id === "rent")?.amount).toBe(500 + 2_000);
    expect(t.percent_costs).toBe(2_800 + 2_000);
    expect(t.written_expenses).toBe(1_000);
    expect(t.profit).toBe(7_200 + 17_000);
    expect(t.days_with_sales).toBe(2);
    expect(t.average_profit).toBe(12_100);
    expect(t.best_day).toEqual({ date: "2026-12-09", profit: 17_000, sales: 20_000 });
  });
});

describe("a percent that changed inside the days", () => {
  it("shows the real share of all the sales", () => {
    const t = sumDays([
      dayProfit("2026-12-08", 10_000, 1, 0, 0, [{ id: "rent", name: "Rent", percent: 5 }]),
      dayProfit("2026-12-09", 10_000, 1, 0, 0, [{ id: "rent", name: "Rent", percent: 10 }]),
    ]);
    expect(t.costs[0]).toMatchObject({ amount: 1_500, percent: 7.5 });
  });
});
