// check.et only does the fetching (src/modules/payment/transfer/checket.ts):
// its answers become our receipt shapes, and our own rules (match.ts) still
// decide. check.et's API is faked here; no key or network needed.
import { lookupReceipt } from "../src/modules/payment/transfer/check";
import { ReceiptServiceDown } from "../src/modules/payment/transfer/http";
import { telebirrDateFromIso, useCheckEt } from "../src/modules/payment/transfer/checket";
import { NO_ACCOUNTS } from "../src/modules/payment/transfer/transfer-accounts";
import type { MatchInput } from "../src/modules/payment/transfer/match";

const accounts = {
  ...NO_ACCOUNTS,
  telebirrPhone: "0911223344",
  telebirrName: "Abebe Kebede",
  cbeAccount: "1000123455678",
  cbeName: "Abebe Kebede Cafe",
};
const input: MatchInput = {
  totalBirr: 450,
  accounts,
  startedAt: new Date("2026-12-10T10:00:00Z"), // 13:00 in Addis Ababa
  now: new Date("2026-12-10T10:20:00Z"),
};

const telebirrReceipt = (over: Record<string, unknown> = {}) => ({
  status: "Completed",
  transaction_type: "Transfer",
  amount: 450,
  currency: "ETB",
  transaction_date: "2026-12-10T13:05:10+03:00",
  payer_name: "Sara Tesfaye",
  payer_account: "2519****8877",
  receiver_name: "Abebe Kebede",
  receiver_account: "2519****3344",
  description: null,
  ...over,
});

type Reply = { status: number; body: Record<string, unknown> };
let replies: Reply[] = [];
let sent: Array<{ url: string; body: Record<string, unknown>; auth: string }> = [];
const realFetch = global.fetch;

beforeEach(() => {
  process.env.CHECK_ET_API_KEY = "chk_test_key";
  delete process.env.CHECK_ET_BANKS;
  replies = [];
  sent = [];
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    sent.push({ url: String(url), body: JSON.parse(String(init?.body ?? "{}")), auth: headers.Authorization });
    const r = replies.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
});
afterAll(() => {
  global.fetch = realFetch;
  delete process.env.CHECK_ET_API_KEY;
});

const verified = (reference: string, receipt: Record<string, unknown>, checksStatus = "pass"): Reply => ({
  status: 200,
  body: { success: true, code: "verified", data: { bank: "telebirr", transaction_number: reference, receipt }, checks: { status: checksStatus } },
});

describe("check.et: switched on only when asked", () => {
  it("is off without a key, and telebirr + CBE by default", () => {
    delete process.env.CHECK_ET_API_KEY;
    expect(useCheckEt("telebirr")).toBe(false);
    process.env.CHECK_ET_API_KEY = "chk_x";
    expect(useCheckEt("telebirr")).toBe(true);
    expect(useCheckEt("cbe")).toBe(true);
    expect(useCheckEt("boa")).toBe(false);
    expect(useCheckEt("dashen")).toBe(false);
    process.env.CHECK_ET_BANKS = "telebirr, boa, dashen";
    expect(useCheckEt("boa")).toBe(true);
    expect(useCheckEt("cbe")).toBe(false);
    expect(useCheckEt("dashen")).toBe(false); // never: our Dashen rule needs data check.et lacks
  });
  it("reads check.et's dates as Addis Ababa time", () => {
    expect(telebirrDateFromIso("2026-12-10T13:05:10+03:00")).toBe("10-12-2026 13:05:10");
    expect(telebirrDateFromIso("2026-12-10T10:05:10Z")).toBe("10-12-2026 13:05:10");
    expect(telebirrDateFromIso("")).toBe("");
  });
});

describe("check.et: telebirr through our own rules", () => {
  it("a good payment to the café passes", async () => {
    replies = [verified("CHU8KX3A1B", telebirrReceipt())];
    const r = await lookupReceipt("telebirr", "chu8kx3a1b", input);
    expect(r.result).toMatchObject({ ok: true, reference: "CHU8KX3A1B", amount: 450 });
    expect(sent[0]).toMatchObject({
      url: "https://api.check.et/api/v1/verify",
      auth: "Bearer chk_test_key",
      body: { bank: "telebirr", transaction_number: "CHU8KX3A1B" },
    });
  });
  it("check.et saying 'verified' isn't enough: our account rule still refuses", async () => {
    replies = [verified("CHU8KX3A1B", telebirrReceipt({ receiver_account: "2519****0000" }))];
    const r = await lookupReceipt("telebirr", "CHU8KX3A1B", input);
    expect(r.result.ok).toBe(false);
  });
  it("our amount and date rules still refuse", async () => {
    replies = [verified("CHU8KX3A1B", telebirrReceipt({ amount: 100 }))];
    expect((await lookupReceipt("telebirr", "CHU8KX3A1B", input)).result.ok).toBe(false);
    replies = [verified("CHU8KX3A1B", telebirrReceipt({ transaction_date: "2026-12-01T09:00:00+03:00" }))];
    expect((await lookupReceipt("telebirr", "CHU8KX3A1B", input)).result.ok).toBe(false);
  });
  it("a payment check.et marks not completed is refused", async () => {
    replies = [{ status: 422, body: { success: false, code: "not_completed", data: { transaction_number: "CHU8KX3A1B", receipt: telebirrReceipt({ status: "Failed" }) }, checks: { status: "fail" } } }];
    expect((await lookupReceipt("telebirr", "CHU8KX3A1B", input)).result.ok).toBe(false);
  });
  it("check.et's 'already verified' (409) still counts as found: our own database decides duplicates", async () => {
    replies = [{ status: 409, body: { success: false, duplicate: true, code: "duplicate", data: { transaction_number: "CHU8KX3A1B", receipt: telebirrReceipt() } } }];
    expect((await lookupReceipt("telebirr", "CHU8KX3A1B", input)).result.ok).toBe(true);
  });
  it("our own 'used before' check still runs before check.et is asked", async () => {
    const used = async () => {
      throw new Error("already used");
    };
    await expect(lookupReceipt("telebirr", "CHU8KX3A1B", input, used)).rejects.toThrow("already used");
    expect(sent).toHaveLength(0);
  });
  it("no such payment: the usual 'telebirr has no payment' answer", async () => {
    replies = [{ status: 404, body: { success: false, code: "not_found" } }];
    const r = await lookupReceipt("telebirr", "CHU8KX3A1B", input);
    expect(r.result).toMatchObject({ ok: false, reason: expect.stringMatching(/no payment/) });
  });
  it.each([
    [503, "provider_unavailable"],
    [502, "invalid_provider_response"],
    [429, "rate_limited"],
    [401, null],
    [500, null],
  ])("check.et %s (%s): 'couldn't reach, try again'", async (status, code) => {
    replies = [{ status, body: code ? { success: false, code } : { message: "x" } }];
    await expect(lookupReceipt("telebirr", "CHU8KX3A1B", input)).rejects.toBeInstanceOf(ReceiptServiceDown);
  });
});

describe("check.et: CBE", () => {
  const cbeReceipt = (over: Record<string, unknown> = {}) => ({
    ...telebirrReceipt(),
    amount: 1450,
    transaction_date: "2026-12-10T13:07:00+03:00",
    receiver_name: "Abebe Kebede Cafe",
    receiver_account: "1****5678",
    payer_account: "1****9911",
    ...over,
  });
  it("sends the FT reference with the café's full account, and our rules pass it", async () => {
    replies = [verified("FT26344ABCDE", cbeReceipt())];
    const r = await lookupReceipt("cbe", "ft26344abcde", { ...input, totalBirr: 1450 });
    expect(sent[0].body).toEqual({ bank: "cbe", transaction_number: "FT26344ABCDE", account_number: "1000123455678" });
    expect(r.result).toMatchObject({ ok: true, reference: "FT26344ABCDE", amount: 1450 });
  });
  it("money to another account is still refused", async () => {
    replies = [verified("FT26344ABCDE", cbeReceipt({ receiver_account: "1****0000" }))];
    expect((await lookupReceipt("cbe", "FT26344ABCDE", { ...input, totalBirr: 1450 })).result.ok).toBe(false);
  });
});
