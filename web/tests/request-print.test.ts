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
});
