import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { countsOf, hasMore, queueTap, queuedTaps, sendTaps, stillShown, withTaps, type QueuedTap, type ScreenOrder } from "@/lib/screens";

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
} as unknown as Storage;

const line = (key: string, quantity: number, done = false): ScreenOrder["items"][number] => ({ id: key + done, key, name: key, quantity, note: null, section: "kitchen", created_at: null, added: false, done });
const order = (items: ReturnType<typeof line>[], status: ScreenOrder["status"] = "new"): ScreenOrder => ({
  id: "o1", order_number: 1, table_number: 2, no_table: false, takeaway: false, qr: false, waiter_name: null, notes: null,
  created_at: "2026-12-18T10:00:00.000Z", status, started_at: null, ready_at: null, items,
});
const tap = (over: Partial<QueuedTap> = {}): QueuedTap => ({ order_id: "o1", screen_id: "k", status: "ready", at: 1, items: { tibs: 2 }, ...over });
const failed = (status?: number) => Object.assign(new Error("x"), { status });

describe("order tablet", () => {
  beforeEach(() => {
    store.clear();
    apiFetch.mockReset();
  });

  it("rings for new orders and for more of the same dish, not for made ones", () => {
    const o = order([line("tibs", 2)]);
    expect(hasMore(o, undefined)).toBe(true);
    expect(hasMore(o, countsOf(o))).toBe(false);
    expect(hasMore(order([line("tibs", 1), line("tibs", 2, true)]), { tibs: 2 })).toBe(true);
    expect(hasMore(order([line("tibs", 3)], "cooking"), { tibs: 2 })).toBe(true);
    expect(hasMore(order([line("tibs", 2, true)], "ready"), undefined)).toBe(false);
  });

  it("hide after: more of the same dish brings the order back with only the new part", () => {
    const at = (iso: string, l: ReturnType<typeof line>) => ({ ...l, created_at: iso });
    const now = Date.parse("2026-12-18T10:40:05.000Z");
    const old = at("2026-12-18T10:00:00.000Z", line("tibs", 2));
    const more = at("2026-12-18T10:40:00.000Z", line("tibs", 1));
    expect(stillShown([order([old])], 30_000, now)).toEqual([]);
    expect(stillShown([order([old, more])], 30_000, now)[0].items).toEqual([more]);
    expect(stillShown([order([old, more])], 30_000, now + 30_000)).toEqual([]);
    expect(stillShown([order([old, more])], 0, now)[0].items).toHaveLength(2);
  });

  it("a waiting Ready covers only what was on the card", () => {
    expect(withTaps([order([line("tibs", 2)])], [tap()], "k")[0].status).toBe("ready");
    const more = withTaps([order([line("tibs", 2), line("shiro", 1)])], [tap()], "k")[0];
    expect(more.status).toBe("new");
    expect(more.items.map((i) => [i.key, i.done])).toEqual([["shiro", false], ["tibs", true]]);
  });

  it("keeps taps with no internet or a server problem, drops refused ones", async () => {
    queueTap(tap());
    apiFetch.mockRejectedValueOnce(failed());
    expect((await sendTaps()).offline).toBe(true);
    apiFetch.mockRejectedValueOnce(failed(502));
    await sendTaps();
    expect(queuedTaps()).toHaveLength(1);
    apiFetch.mockRejectedValueOnce(failed(403));
    expect((await sendTaps()).refused).toHaveLength(1);
    expect(queuedTaps()).toHaveLength(0);
  });

  it("a tap made while another is being sent is not lost or sent twice", async () => {
    queueTap(tap({ status: "cooking", at: 1 }));
    apiFetch.mockImplementationOnce(async () => queueTap(tap({ at: 2 })));
    apiFetch.mockResolvedValue({});
    await Promise.all([sendTaps(), sendTaps()]);
    expect(apiFetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toEqual({ screen_id: "k", status: "ready", items: { tibs: 2 } });
    expect(queuedTaps()).toHaveLength(0);
  });
});
