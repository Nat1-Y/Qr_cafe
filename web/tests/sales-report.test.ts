import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { i18n } from "@/lib/i18n";
import { buildSalesReport, makeSalesPdf, salesReportHtml, type SalesReportData } from "@/lib/sales-report";

const data = (items = 3): SalesReportData => ({
  report_date: "2026-12-10T15:00:00Z",
  summary: { total_orders: 3, total_sales: 365, refunds: 150, cancelled_orders: 1, unpaid: 70, unpaid_orders: 1 },
  payment_breakdown: [
    { method: "cash", amount: 330, count: 3 },
    { method: "not_written", amount: 35, count: 0 },
  ],
  employee_activity: [
    { employee_id: "w1", employee_name: "አበበ <b>", orders_count: 2, total_sales: 330 },
    { employee_id: null, employee_name: "QR guests", orders_count: 1, total_sales: 35 },
  ],
  items: Array.from({ length: items }, (_, i) => ({ name: `ማኪያቶ ${i + 1}`, quantity: 2, amount: 100 })),
});

const font = (w: string) =>
  readFileSync(path.resolve(__dirname, `../public/fonts/NotoSansEthiopic-${w}.ttf`)).toString("base64");

const before = i18n.getLang();
beforeAll(() => i18n.setLang("am"));
afterAll(() => i18n.setLang(before));

describe("sales report", () => {
  it("has three parts with totals, in Amharic", () => {
    const r = buildSalesReport(data(), "2026-12-10", "2026-12-10");
    expect(r.parts.map((p) => p.key)).toEqual(["paidWith", "waiters", "items"]);
    expect(r.parts[0].total).toEqual({ count: 3, money: 365 });
    expect(r.parts[0].lines[1].name).toBe("አልተጻፈም");
    expect(r.parts[1].lines[1].name).toBe("QR እንግዶች");
    expect(r.sales).toEqual({ name: "ጠቅላላ ሽያጭ", count: 3, money: 365 });
  });

  it("prints names as plain text", () => {
    const html = salesReportHtml(buildSalesReport(data(), "2026-12-10", "2026-12-11"));
    expect(html).toContain("አበበ &lt;b&gt;");
    expect(html).not.toContain("<b>አ");
    expect(html).toContain("365 ብር");
  });

  it("makes a PDF, on more pages when many items sold", async () => {
    const fonts = { regular: font("Regular"), bold: font("Bold") };
    const short = await makeSalesPdf(buildSalesReport(data(), "2026-12-10", "2026-12-10"), fonts);
    expect(short.getNumberOfPages()).toBe(1);
    const long = await makeSalesPdf(buildSalesReport(data(120), "2026-12-10", "2026-12-10"), fonts);
    expect(long.getNumberOfPages()).toBeGreaterThan(2);
  });
});
