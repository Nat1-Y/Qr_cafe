import { describe, expect, it } from "vitest";
import { paperHtml } from "@/lib/request-print";

describe("request paper in the print window", () => {
  it("shows the request, and names with < or & stay plain text", () => {
    const html = paperHtml({
      title: "Purchase request",
      time: "2026-12-25T09:00:00Z",
      parts: [{ number: 7, info: [{ label: "For store", value: "Bar <1>" }], items: [{ name: "<img src=x>", quantity: 3, unit: "bottle" }], note: "a & b" }],
    });
    expect(html).toContain("#7");
    expect(html).toContain("Bar &lt;1&gt;");
    expect(html).toContain("&lt;img src=x&gt;");
    expect(html).toContain("a &amp; b");
    expect(html).not.toContain("<img");
  });

  it("items sold: sections, how many, birr and totals", () => {
    const html = paperHtml({
      title: "Items sold",
      time: "2026-12-25T09:00:00Z",
      parts: [],
      sold: {
        period: "25/12/2026",
        filter: "Bar1",
        sections: [
          { section: "Bar1", rows: [{ item: "Beer <b>", qty: 12, money: 1440 }], qty: 12, money: 1440 },
          { section: "Kitchen", rows: [{ item: "Shiro", qty: 1, money: 180.5 }], qty: 1, money: 180.5 },
        ],
        qty: 13,
        money: 1620.5,
        orders: 4,
      },
    });
    for (const s of ["25/12/2026", "Beer &lt;b&gt;", "1,440.00", "180.50", "1,620.50"]) expect(html).toContain(s);
  });
});
