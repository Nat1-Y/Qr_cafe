import * as http from "../src/modules/payment/transfer/http";
import { CbeLinkRefused, fetchCbeReceipt } from "../src/modules/payment/transfer/cbe";

const answer = (status: number, body: string) =>
  jest.spyOn(http, "httpsGet").mockResolvedValue({ status, contentType: "application/json", body: Buffer.from(body) });

describe("CBE receipt links", () => {
  afterEach(() => jest.restoreAllMocks());
  const link = { kind: "new", token: "v2-abc123def456ghi789" } as const;

  it("says the link was refused when CBE wants the app headers", async () => {
    answer(400, JSON.stringify({ error: "Missing Headers", detail: "X-App-ID and X-App-Version headers are required.", status: 400 }));
    await expect(fetchCbeReceipt(link, "1000123455678")).rejects.toBeInstanceOf(CbeLinkRefused);
  });

  it("a CBE outage is not a refused link", async () => {
    answer(502, "");
    const err = await fetchCbeReceipt(link, "1000123455678").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(http.ReceiptServiceDown);
    expect(err).not.toBeInstanceOf(CbeLinkRefused);
  });

  it("checks an FT number at the address that needs no app headers", async () => {
    const get = answer(404, "");
    await expect(fetchCbeReceipt({ kind: "legacy", reference: "FT26344ABCDE", suffix: null }, "1000123455678")).resolves.toBeNull();
    expect(get.mock.calls[0][0]).toBe("https://apps.cbe.com.et:100/?id=FT26344ABCDE23455678");
  });
});
