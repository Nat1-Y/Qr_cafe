import { afterEach, describe, expect, it } from "vitest";
import { createI18n } from "@/lib/shared/i18n-engine";
import { i18n, t, tn } from "@/lib/i18n";
import { translateProps } from "@/lib/i18n/jsx/translate-props";
import { amharic } from "@/lib/i18n/am";

const mini = () =>
  createI18n([
    {
      Save: "አስቀምጥ",
      Paid: "ተከፍሏል",
      "Table {n}": "ጠረጴዛ {n}",
      "{n} items": "{n} እቃዎች",
      "Paid with: {method}": "የተከፈለው በ፦ {method}",
      Cash: "ካሽ",
    },
  ]);

describe("i18n engine", () => {
  it("looks up plain text and fills holes", () => {
    const e = mini();
    expect(e.t("Save")).toBe("አስቀምጥ");
    expect(e.t("Table {n}", { n: 5 })).toBe("ጠረጴዛ 5");
    expect(e.t("Not in the list")).toBe("Not in the list");
  });

  it("matches ready-made text against {hole} keys", () => {
    const e = mini();
    expect(e.tr("Table 12")).toBe("ጠረጴዛ 12");
    expect(e.tr("3 items")).toBe("3 እቃዎች");
    // a captured word that is itself English gets translated too
    expect(e.tr("Paid with: Cash")).toBe("የተከፈለው በ፦ ካሽ");
  });

  it("keeps outer spaces and reuses entries for 'Save:' and 'Save…'", () => {
    const e = mini();
    expect(e.tr(" Save ")).toBe(" አስቀምጥ ");
    expect(e.tr("Save:")).toBe("አስቀምጥ:");
    expect(e.tr("Save…")).toBe("አስቀምጥ…");
  });

  it("does nothing in English", () => {
    const e = mini();
    e.setLang("en");
    expect(e.t("Save")).toBe("Save");
    expect(e.t("Table {n}", { n: 2 })).toBe("Table 2");
    expect(e.tr("Paid")).toBe("Paid");
  });
});

describe("app word lists", () => {
  afterEach(() => i18n.setLang("am"));

  it("translates through t and tn", () => {
    i18n.setLang("am");
    expect(t("Orders")).toBe("ኦርደሮች");
    expect(tn(1, "{n} item", "{n} items")).toBe("1 እቃ");
    expect(tn(4, "{n} item", "{n} items")).toBe("4 እቃዎች");
    i18n.setLang("en");
    expect(tn(1, "{n} item", "{n} items")).toBe("1 item");
  });

  it("keeps every {hole} of the English key in the Amharic", () => {
    const bad: string[] = [];
    for (const list of amharic)
      for (const [en, am] of Object.entries(list)) {
        // A hole glued to a word ("order{x}") is the English plural "s": Amharic may drop it.
        const all = new Set([...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
        const must = new Set([...en.matchAll(/(^|[^A-Za-z])\{(\w+)\}/g)].map((m) => m[2]));
        const have = new Set([...am.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
        if ([...must].some((h) => !have.has(h)) || [...have].some((h) => !all.has(h))) bad.push(`${en} → ${am}`);
      }
    expect(bad).toEqual([]);
  });
});

describe("JSX text swap", () => {
  afterEach(() => i18n.setLang("am"));

  it("swaps text children and text props", () => {
    i18n.setLang("am");
    const p = translateProps("button", { children: "Save", title: "Close", className: "Save" });
    expect(p).toEqual({ children: "አስቀምጥ", title: "ዝጋ", className: "Save" });
    const arr = translateProps("p", { children: ["Orders", 5, null] }) as { children: unknown[] };
    expect(arr.children).toEqual(["ኦርደሮች", 5, null]);
  });

  it("leaves code, typed-in fields and opted-out elements alone", () => {
    i18n.setLang("am");
    const props = { children: "Save" };
    expect(translateProps("code", props)).toBe(props);
    const opt = { children: "Save", "data-no-translate": true };
    expect(translateProps("span", opt)).toBe(opt);
  });

  it("returns the same props object in English", () => {
    i18n.setLang("en");
    const props = { children: "Save" };
    expect(translateProps("span", props)).toBe(props);
  });
});

describe("dates", () => {
  afterEach(() => i18n.setLang("en"));
  const d = new Date(2026, 11, 14, 19, 41);

  it("uses Amharic month names and a 24-hour clock in Amharic", () => {
    i18n.setLang("am");
    expect(d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })).toContain("ዲሴም");
    const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    expect(time).toContain("19:41");
    expect(time).not.toMatch(/ጥዋት|ከሰዓት/);
  });

  it("leaves English and other named locales alone", () => {
    i18n.setLang("en");
    expect(d.toLocaleDateString("en-GB", { month: "short" })).toBe("Dec");
    i18n.setLang("am");
    expect(d.toLocaleDateString("de-DE", { month: "short" })).toMatch(/^Dez/);
  });
});

describe("loose patterns", () => {
  const e = createI18n([{ "{amount} to {merchant}": "{amount} ለ{merchant}" }]);
  e.setLang("am");

  it("still fill in values", () => {
    expect(e.tr("250 ETB to Abebe")).toBe("250 ETB ለAbebe");
  });

  it("leave an English sentence alone", () => {
    const s = "Type the setup code from your manager to link this till to its branch.";
    expect(e.tr(s)).toBe(s);
  });
});
