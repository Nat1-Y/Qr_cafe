// Telegram rules that need no database: limits, opening hours, local days,
// and message text (escaping, both languages).
import {
  alertOn,
  isOpenAt,
  parseBranchSettings,
  SETTING_DEFAULTS,
  SETTING_KEYS,
  validateBranchSettings,
} from "../src/modules/telegram/telegram-alerts";
import { addDays, localParts, mondayOf, periodRange } from "../src/modules/telegram/telegram-time";
import { esc, newQrOrderText, salesText, voidText } from "../src/modules/telegram/telegram-text";

describe("limits", () => {
  it("reads saved values and ignores bad ones", () => {
    const s = parseBranchSettings([
      { key: SETTING_KEYS.reportTime, value: "21:30" },
      { key: SETTING_KEYS.voidMinAmount, value: "250" },
      { key: SETTING_KEYS.lateOrderMinutes, value: "2" }, // below the minimum of 5
      { key: SETTING_KEYS.openFrom, value: "7am" },
    ]);
    expect(s.reportTime).toBe("21:30");
    expect(s.voidMinAmount).toBe(250);
    expect(s.lateOrderMinutes).toBe(SETTING_DEFAULTS.lateOrderMinutes);
    expect(s.openFrom).toBe(SETTING_DEFAULTS.openFrom);
  });

  it("checks the owner's changes with plain messages", () => {
    expect(validateBranchSettings({ reportTime: "23:15", voidManyCount: 4 })).toEqual([
      [SETTING_KEYS.reportTime, "23:15"],
      [SETTING_KEYS.voidManyCount, "4"],
    ]);
    expect(() => validateBranchSettings({ reportTime: "25:00" })).toThrow("Enter a time like 22:00.");
    expect(() => validateBranchSettings({ deviceOfflineMinutes: 1 })).toThrow(/Choose a number from 10/);
  });

  it("opening hours, also past midnight", () => {
    expect(isOpenAt({ openFrom: "06:00", openUntil: "23:00" }, 7 * 60)).toBe(true);
    expect(isOpenAt({ openFrom: "06:00", openUntil: "23:00" }, 23 * 60 + 30)).toBe(false);
    expect(isOpenAt({ openFrom: "18:00", openUntil: "02:00" }, 60)).toBe(true);
    expect(isOpenAt({ openFrom: "18:00", openUntil: "02:00" }, 12 * 60)).toBe(false);
    expect(isOpenAt({ openFrom: "00:00", openUntil: "00:00" }, 3 * 60)).toBe(true);
  });

  it("alerts start on or off by kind of chat", () => {
    expect(alertOn("person", {}, "daily_report")).toBe(true);
    expect(alertOn("person", {}, "new_qr_order")).toBe(false);
    expect(alertOn("staff_group", {}, "new_qr_order")).toBe(true);
    expect(alertOn("staff_group", {}, "daily_report")).toBe(false); // never for groups
    expect(alertOn("person", { daily_report: false }, "daily_report")).toBe(false);
  });
});

describe("local days", () => {
  const tz = "Africa/Addis_Ababa";
  it("uses the branch's own clock", () => {
    // 22:30 UTC is 01:30 the next day in Addis Ababa.
    expect(localParts(new Date("2026-11-23T22:30:00Z"), tz)).toEqual({ date: "2026-11-24", minute: 90, weekday: 2 });
  });
  it("weeks start on Monday; months on the 1st", () => {
    expect(mondayOf("2026-11-29")).toBe("2026-11-23"); // a Sunday
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    const now = new Date("2026-11-25T10:00:00Z");
    const week = periodRange("week", tz, now);
    expect(week.fromDate).toBe("2026-11-23");
    expect(week.from.toISOString()).toBe("2026-11-22T21:00:00.000Z");
    expect(week.to.getTime()).toBe(now.getTime());
    expect(periodRange("month", tz, now).fromDate).toBe("2026-11-01");
    expect(periodRange("yesterday", tz, now).to.toISOString()).toBe("2026-11-24T20:59:59.999Z");
  });
});

describe("message text", () => {
  it("escapes everything from the database", () => {
    expect(esc("<b>Tom & Jerry</b>")).toBe("&lt;b&gt;Tom &amp; Jerry&lt;/b&gt;");
    const html = newQrOrderText("en", {
      orderNumber: 12,
      place: { table: 5, noTable: false },
      total: 420,
      lines: [{ name: "<script>", quantity: 2, note: "no <sugar>" }],
      waiterName: null,
      paidOnline: "telebirr",
    });
    expect(html).toContain("2 × &lt;script&gt;");
    expect(html).toContain("no &lt;sugar&gt;");
    expect(html).toContain("Table 5");
    expect(html).toContain("420 ETB");
  });

  it("speaks Amharic, places included", () => {
    const html = voidText("am", {
      branchName: "Bole",
      orderNumber: 7,
      place: { table: null, noTable: true },
      amount: 850,
      by: null,
      wasPaid: true,
    });
    expect(html).toContain("ትዕዛዝ ተሰርዟል");
    expect(html).toContain("ጠረጴዛ የለም");
    expect(html).toContain("850 ETB");
  });

  it("a day with nothing says so", () => {
    const empty = {
      branchName: "Bole",
      orders: 0,
      cancelledOrders: 0,
      cancelledAmount: 0,
      paidOrders: 0,
      paidAmount: 0,
      unpaidOrders: 0,
      unpaidAmount: 0,
      byMethod: [],
      topItems: [],
      bestWaiter: null,
      expenses: 0,
    };
    expect(salesText("en", { title: "Daily report", when: "Tue" }, empty)).toContain("No sales yet.");
  });
});
