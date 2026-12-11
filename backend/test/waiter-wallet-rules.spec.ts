// Waiter wallet rules: money per item counts from the day it is saved, and
// payouts can never be more than the wallet has.
import {
  cleanPayout,
  cleanRewards,
  paidByWaiter,
  parsePayouts,
  parseRewards,
  rewardPeriods,
  rewardsForDay,
  serializePayouts,
  withNewRewards,
  WalletInputError,
} from "../src/modules/waiter-wallet/waiter-wallet-rules";

const BEER = "11111111-1111-4111-8111-111111111111";
const WINE = "22222222-2222-4222-8222-222222222222";

describe("waiter wallet rules", () => {
  it("earns nothing before the first save; a change counts from its day", () => {
    let store = parseRewards(null);
    expect(rewardsForDay(store, "2026-12-01")).toEqual({});

    store = withNewRewards(store, "2026-12-05", { [BEER]: 2 });
    store = withNewRewards(store, "2026-12-10", { [BEER]: 3, [WINE]: 100 });
    expect(rewardsForDay(store, "2026-12-04")).toEqual({});
    expect(rewardsForDay(store, "2026-12-07")).toEqual({ [BEER]: 2 });
    expect(rewardsForDay(store, "2026-12-11")).toEqual({ [BEER]: 3, [WINE]: 100 });

    // A second save on the same day replaces that day's list.
    store = withNewRewards(store, "2026-12-10", { [BEER]: 5 });
    expect(store.versions).toHaveLength(2);
    expect(rewardsForDay(store, "2026-12-10")).toEqual({ [BEER]: 5 });

    // Survives being stored and read back.
    expect(parseRewards(JSON.stringify(store))).toEqual(store);
  });

  it("turns lists into day periods for SQL", () => {
    let store = withNewRewards({ versions: [] }, "2026-12-05", { [BEER]: 2 });
    store = withNewRewards(store, "2026-12-10", { [BEER]: 3 });
    expect(rewardPeriods(store)).toEqual([
      { item: BEER, reward: 2, from: "2026-12-05", to: "2026-12-09" },
      { item: BEER, reward: 3, from: "2026-12-10", to: null },
    ]);
  });

  it("checks money per item", () => {
    expect(cleanRewards({ [BEER]: "2.5", [WINE]: "" })).toEqual({ [BEER]: 2.5 });
    expect(cleanRewards({ [BEER]: 0 })).toEqual({});
    expect(() => cleanRewards({ [BEER]: -1 })).toThrow(WalletInputError);
    expect(() => cleanRewards({ "not-an-id": 1 })).toThrow(WalletInputError);
    expect(() => cleanRewards([1])).toThrow(WalletInputError);
  });

  it("never pays more than the wallet has", () => {
    expect(cleanPayout({ amount: "100", note: "  cash  " }, 150)).toEqual({ amount: 100, note: "cash" });
    expect(cleanPayout({ amount: 150 }, 150)).toEqual({ amount: 150, note: null });
    expect(() => cleanPayout({ amount: 150.01 }, 150)).toThrow(WalletInputError);
    expect(() => cleanPayout({ amount: 0 }, 150)).toThrow(WalletInputError);
    expect(() => cleanPayout({}, 150)).toThrow(WalletInputError);
  });

  it("adds up payouts per waiter", () => {
    const raw = serializePayouts([
      { id: "a", waiter_id: "w1", amount: 50, paid_at: "2026-12-01T10:00:00.000Z", by_id: null, by_name: null, note: null },
      { id: "b", waiter_id: "w1", amount: 25.5, paid_at: "2026-12-03T10:00:00.000Z", by_id: null, by_name: "Owner", note: null },
      { id: "c", waiter_id: "w2", amount: 10, paid_at: "2026-12-02T10:00:00.000Z", by_id: null, by_name: null, note: null },
    ]);
    const paid = paidByWaiter(parsePayouts(raw));
    expect(paid.get("w1")).toEqual({ total: 75.5, last: "2026-12-03T10:00:00.000Z" });
    expect(paid.get("w2")?.total).toBe(10);
    expect(parsePayouts("broken")).toEqual([]);
  });
});
