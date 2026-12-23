// Every message the bot sends, in English and Amharic. Short sentences and
// common words (staff are not strong English readers). Telegram HTML: only
// <b>, <i>, <code>; every value from the database goes through esc().
//
// The Amharic was written for this system; have a native speaker read it
// once and change any word here — nothing else needs to change.

import { formatETB, humanize } from "../../common/format/labels";
import type { Lang, LowStockItem, OpenOrder, OrderAlert, OrderLogEntry, PeriodLabel, Place, SalesSummary, VoidAlert, WeeklySummary } from "./telegram-types";

export function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

const money = (n: number) => esc(formatETB(n));
const num = (n: number) => new Intl.NumberFormat("en-US").format(n);

/** "Table 4" / "ጠረጴዛ 4", "Takeaway", "No table". */
export function placeText(lang: Lang, place: Place) {
  if (place.table) return lang === "am" ? `ጠረጴዛ ${place.table}` : `Table ${place.table}`;
  if (place.noTable) return lang === "am" ? "ጠረጴዛ የለም" : "No table";
  return lang === "am" ? "ቴክአዌይ" : "Takeaway";
}

function orderNo(lang: Lang, n: number | null) {
  if (n == null) return lang === "am" ? "ኦርደር" : "Order";
  return lang === "am" ? `ኦርደር #${n}` : `Order #${n}`;
}

/** Payment method key → words ("cash" → "Cash", "telebirr" → "telebirr"). */
export function methodText(lang: Lang, method: string) {
  if (lang === "am") {
    const am: Record<string, string> = { cash: "ካሽ", card: "ካርድ", bank: "ባንክ", bank_transfer: "የባንክ ዝውውር", credit: "ዱቤ", org_credit: "የድርጅት ሂሳብ" };
    if (am[method.toLowerCase()]) return am[method.toLowerCase()];
  }
  return humanize(method);
}

function pct(now: number, before: number): string {
  if (before <= 0) return now > 0 ? "▲" : "";
  const p = Math.round(((now - before) / before) * 100);
  if (p === 0) return "＝";
  return p > 0 ? `▲ ${p}%` : `▼ ${Math.abs(p)}%`;
}

const W = {
  en: {
    orders: "Orders",
    cancelled: "cancelled",
    moneyIn: "Money in",
    notPaid: "Not paid yet",
    ordersWord: (n: number) => (n === 1 ? "1 order" : `${num(n)} orders`),
    howPaid: "How people paid",
    topItems: "Top items",
    bestWaiter: "Best waiter",
    expenses: "Expenses",
    leftAfter: "Left after expenses",
    noSales: "No sales yet.",
    allBranches: "All branches",
  },
  am: {
    orders: "ኦርደሮች",
    cancelled: "የተሰረዙ",
    moneyIn: "የገባ ገንዘብ",
    notPaid: "ያልተከፈለ",
    ordersWord: (n: number) => `${num(n)} ኦርደር`,
    howPaid: "የክፍያ መንገዶች",
    topItems: "በብዛት የተሸጡ",
    bestWaiter: "ምርጥ ዌይተር",
    expenses: "ወጪዎች",
    leftAfter: "ከወጪ በኋላ የቀረ",
    noSales: "እስካሁን ሽያጭ የለም።",
    allBranches: "ሁሉም ቅርንጫፎች",
  },
};

// ── Reports ─────────────────────────────────────────────────────────────────

export function salesText(lang: Lang, period: PeriodLabel, s: SalesSummary): string {
  const w = W[lang];
  const lines = [`📊 <b>${esc(period.title)} — ${esc(s.branchName)}</b>`, `<i>${esc(period.when)}</i>`, ""];
  if (s.orders === 0 && s.cancelledOrders === 0 && s.expenses === 0) {
    lines.push(w.noSales);
    return lines.join("\n");
  }
  const cancelled = s.cancelledOrders ? ` (${num(s.cancelledOrders)} ${w.cancelled})` : "";
  lines.push(`${w.orders}: <b>${num(s.orders)}</b>${cancelled}`);
  lines.push(`${w.moneyIn}: <b>${money(s.paidAmount)}</b>`);
  if (s.unpaidOrders > 0) lines.push(`${w.notPaid}: ${w.ordersWord(s.unpaidOrders)}, ${money(s.unpaidAmount)}`);
  if (s.byMethod.length) {
    lines.push("", `<b>${w.howPaid}</b>`);
    for (const m of s.byMethod) lines.push(`• ${esc(methodText(lang, m.method))}: ${money(m.amount)} (${num(m.count)})`);
  }
  if (s.topItems.length) {
    lines.push("", `<b>${w.topItems}</b>`);
    s.topItems.forEach((it, i) => lines.push(`${i + 1}. ${esc(it.name)} × ${num(it.quantity)}`));
  }
  if (s.bestWaiter) {
    lines.push("", `${w.bestWaiter}: <b>${esc(s.bestWaiter.name)}</b> — ${money(s.bestWaiter.amount)}`);
  }
  if (s.expenses > 0) {
    lines.push("", `${w.expenses}: ${money(s.expenses)}`);
    lines.push(`${w.leftAfter}: <b>${money(s.paidAmount - s.expenses)}</b>`);
  }
  return lines.join("\n");
}

/** /branches: money in per branch, and the total. */
export function branchesText(lang: Lang, when: string, rows: Array<{ name: string; amount: number; orders: number }>): string {
  const w = W[lang];
  const title = lang === "am" ? "የዛሬ ሽያጭ በቅርንጫፍ" : "Today by branch";
  const lines = [`🏪 <b>${title}</b>`, `<i>${esc(when)}</i>`, ""];
  let total = 0;
  for (const r of rows) {
    total += r.amount;
    lines.push(`• ${esc(r.name)}: <b>${money(r.amount)}</b> (${w.ordersWord(r.orders)})`);
  }
  if (rows.length > 1) lines.push("", `${w.allBranches}: <b>${money(total)}</b>`);
  return lines.join("\n");
}

export function weeklyText(lang: Lang, s: WeeklySummary): string {
  const am = lang === "am";
  const lines = [
    `📅 <b>${am ? "የሳምንቱ ማጠቃለያ" : "Weekly summary"} — ${esc(s.branchName)}</b>`,
    `<i>${esc(s.when)}</i>`,
    "",
    `${am ? "የገባ ገንዘብ" : "Money in"}: <b>${money(s.thisWeek.amount)}</b> ${pct(s.thisWeek.amount, s.lastWeek.amount)}`,
    `${am ? "ያለፈው ሳምንት" : "Week before"}: ${money(s.lastWeek.amount)}`,
    `${am ? "ኦርደሮች" : "Orders"}: <b>${num(s.thisWeek.orders)}</b> ${pct(s.thisWeek.orders, s.lastWeek.orders)}`,
  ];
  if (s.bestDay) lines.push(`${am ? "ምርጥ ቀን" : "Best day"}: <b>${esc(s.bestDay.label)}</b> — ${money(s.bestDay.amount)}`);
  if (s.bestWaiter) lines.push(`${am ? "ምርጥ ዌይተር" : "Best waiter"}: <b>${esc(s.bestWaiter.name)}</b> — ${money(s.bestWaiter.amount)}`);
  if (s.expenses > 0) {
    lines.push(`${am ? "ወጪዎች" : "Expenses"}: ${money(s.expenses)}`);
    lines.push(`${am ? "ከወጪ በኋላ የቀረ" : "Left after expenses"}: <b>${money(s.thisWeek.amount - s.expenses)}</b>`);
  }
  return lines.join("\n");
}

export function lowStockText(lang: Lang, branchName: string, items: LowStockItem[], asked = false): string {
  const am = lang === "am";
  if (!items.length) {
    return am ? `📦 <b>${esc(branchName)}</b>\nያለቀ እቃ የለም። 👍` : `📦 <b>${esc(branchName)}</b>\nNothing is low. 👍`;
  }
  const title = asked ? (am ? "ዝቅ ያሉ እቃዎች" : "Low stock") : am ? "እቃ እያለቀ ነው" : "Running low";
  const lines = [`📦 <b>${title} — ${esc(branchName)}</b>`, ""];
  for (const it of items.slice(0, 40)) {
    const unit = esc(it.unit);
    lines.push(
      am
        ? `• <b>${esc(it.name)}</b>: ${num(it.quantity)} ${unit} ቀርቷል (ማስጠንቀቂያ ${num(it.min)} ${unit})`
        : `• <b>${esc(it.name)}</b>: ${num(it.quantity)} ${unit} left (warn below ${num(it.min)} ${unit})`,
    );
  }
  if (items.length > 40) lines.push(am ? `…እና ሌሎች ${items.length - 40}` : `…and ${items.length - 40} more`);
  return lines.join("\n");
}

export function openOrdersText(lang: Lang, branchName: string, orders: OpenOrder[], total: { count: number; amount: number }): string {
  const am = lang === "am";
  if (!total.count) return am ? `🧾 <b>${esc(branchName)}</b>\nክፍት ኦርደር የለም።` : `🧾 <b>${esc(branchName)}</b>\nNo open orders.`;
  const lines = [
    `🧾 <b>${am ? "ክፍት ኦርደሮች" : "Open orders"} — ${esc(branchName)}</b>`,
    am
      ? `${num(total.count)} ኦርደር ገና አልተከፈለም፤ ${money(total.amount)}`
      : `${W.en.ordersWord(total.count)} not paid yet, ${money(total.amount)}`,
    "",
  ];
  for (const o of orders) {
    const who = o.waiterName ? ` · ${esc(o.waiterName)}` : "";
    lines.push(`• ${esc(orderNo(lang, o.orderNumber))} · ${esc(placeText(lang, o.place))} · ${money(o.amount)} · ${minutes(lang, o.minutes)}${who}`);
  }
  if (total.count > orders.length) lines.push(am ? `…እና ሌሎች ${total.count - orders.length}` : `…and ${total.count - orders.length} more`);
  return lines.join("\n");
}

function minutes(lang: Lang, m: number) {
  if (m >= 120) {
    const h = Math.floor(m / 60);
    return lang === "am" ? `${h} ሰዓት` : `${h} h`;
  }
  return lang === "am" ? `${m} ደቂቃ` : `${m} min`;
}

// ── Owner alerts ────────────────────────────────────────────────────────────

export function voidText(lang: Lang, v: VoidAlert): string {
  const am = lang === "am";
  const lines = [
    `❌ <b>${am ? "ኦርደር ተሰርዟል" : "Order cancelled"} — ${esc(v.branchName)}</b>`,
    `${esc(orderNo(lang, v.orderNumber))} · ${esc(placeText(lang, v.place))} · <b>${money(v.amount)}</b>`,
    `${am ? "የሰረዘው" : "By"}: ${esc(v.by ?? (am ? "አይታወቅም" : "not known"))}`,
  ];
  if (v.wasPaid) lines.push(am ? "⚠️ ይህ ኦርደር ተከፍሎበት ነበር።" : "⚠️ This order had been paid.");
  return lines.join("\n");
}

export function manyVoidsText(lang: Lang, branchName: string, who: string, count: number, amount: number): string {
  return lang === "am"
    ? `⚠️ <b>ብዙ የተሰረዙ ኦርደሮች — ${esc(branchName)}</b>\n<b>${esc(who)}</b> ዛሬ ${num(count)} ኦርደሮችን ሰርዟል (${money(amount)})።`
    : `⚠️ <b>Many cancelled orders — ${esc(branchName)}</b>\n<b>${esc(who)}</b> cancelled ${num(count)} orders today (${money(amount)}).`;
}

export function expenseText(
  lang: Lang,
  e: { branchName: string; amount: number; category: string; description: string | null; by: string | null },
): string {
  const am = lang === "am";
  const lines = [
    `💸 <b>${am ? "አዲስ ወጪ" : "New expense"} — ${esc(e.branchName)}</b>`,
    `<b>${money(e.amount)}</b> · ${esc(humanize(e.category))}`,
  ];
  if (e.description) lines.push(`“${esc(e.description)}”`);
  if (e.by) lines.push(`${am ? "የመዘገበው" : "By"}: ${esc(e.by)}`);
  return lines.join("\n");
}

export function deviceOfflineText(lang: Lang, branchName: string, device: string, mins: number): string {
  return lang === "am"
    ? `📴 <b>የካሽ ማሽን ከመስመር ውጭ ነው — ${esc(branchName)}</b>\n“${esc(device)}” ለ${minutes(lang, mins)} ከሰርቨሩ ጋር አልተገናኘም።\nበሱ ላይ የሚወሰዱ ኦርደሮች ተቀምጠዋል፤ ሲገናኝ ይላካሉ። ኢንተርኔቱን እና ኮምፒውተሩን ያረጋግጡ።`
    : `📴 <b>Till offline — ${esc(branchName)}</b>\n“${esc(device)}” has not reached the server for ${minutes(lang, mins)}.\nOrders taken on it are kept and will be sent when it is back. Check its internet and power.`;
}

export function deviceBackText(lang: Lang, branchName: string, device: string): string {
  return lang === "am"
    ? `✅ <b>የካሽ ማሽኑ ተመልሷል — ${esc(branchName)}</b>\n“${esc(device)}” እንደገና ከሰርቨሩ ጋር ተገናኝቷል።`
    : `✅ <b>Till back online — ${esc(branchName)}</b>\n“${esc(device)}” is reaching the server again.`;
}

export function approvalText(lang: Lang, branchName: string, device: string, reason: string | null): string {
  const am = lang === "am";
  const lines = [
    `🗑️ <b>${am ? "መረጃ ለማጥፋት ጥያቄ" : "Request to clear data"} — ${esc(branchName)}</b>`,
    am
      ? `“${esc(device)}” የተቀመጠ መረጃውን ማጥፋት ይፈልጋል።`
      : `The till “${esc(device)}” asks to delete the data saved on it.`,
  ];
  if (reason) lines.push(`${am ? "ምክንያት" : "Reason"}: ${esc(reason)}`);
  return lines.join("\n");
}

export function approvalDoneText(lang: Lang, original: string, approved: boolean, by: string): string {
  const tail = approved
    ? lang === "am" ? `✅ <b>${esc(by)}</b> ፈቅዷል።` : `✅ Approved by <b>${esc(by)}</b>.`
    : lang === "am" ? `❌ <b>${esc(by)}</b> አልፈቀደም።` : `❌ Rejected by <b>${esc(by)}</b>.`;
  return `${original}\n\n${tail}`;
}

// ── Buying, cleaning, transfers, profit, debts ─────────────────────────────

/** A buying request, buy order or return waits for an OK. */
export function buyingWaitingText(
  lang: Lang,
  b: { branchName: string; what: "request" | "order" | "return"; code: string; by: string | null; detail: string | null },
): string {
  const am = lang === "am";
  const what = {
    request: am ? "የግዢ ጥያቄ" : "Buying request",
    order: am ? "የግዢ ኦርደር" : "Buy order",
    return: am ? "እቃ መመለስ" : "Return to supplier",
  }[b.what];
  const lines = [
    `🛒 <b>${what} ${esc(b.code)} ${am ? "ፈቃድዎን ይጠብቃል" : "waits for your OK"} — ${esc(b.branchName)}</b>`,
  ];
  if (b.by) lines.push(`${am ? "የጠየቀው" : "From"}: ${esc(b.by)}`);
  if (b.detail) lines.push(esc(b.detail));
  lines.push(am ? "በዳሽቦርዱ ላይ ይፍቀዱ፣ ይመልሱ ወይም አይቀበሉ።" : "Open Buying in the dashboard to approve, send back or reject.");
  return lines.join("\n");
}

/** Your own request, buy order or return was decided. */
export function buyingDecidedText(
  lang: Lang,
  b: { code: string; decision: "approved" | "sent_back" | "rejected"; by: string | null; note: string | null },
): string {
  const am = lang === "am";
  const head = {
    approved: am ? `✅ <b>${esc(b.code)} ተፈቅዷል</b>` : `✅ <b>${esc(b.code)} was approved</b>`,
    sent_back: am ? `↩️ <b>${esc(b.code)} ተመልሷል</b>` : `↩️ <b>${esc(b.code)} was sent back</b>`,
    rejected: am ? `❌ <b>${esc(b.code)} አልተፈቀደም</b>` : `❌ <b>${esc(b.code)} was rejected</b>`,
  }[b.decision];
  const lines = [head];
  if (b.by) lines.push(`${am ? "የወሰነው" : "By"}: ${esc(b.by)}`);
  if (b.note) {
    const label = b.decision === "sent_back" ? (am ? "የሚስተካከል" : "Fix this") : am ? "ምክንያት" : "Why";
    lines.push(`${label}: <i>${esc(b.note)}</i>`);
  }
  return lines.join("\n");
}

/** Goods ordered from a supplier have not come in time. */
export function buyingLateText(lang: Lang, branchName: string, orders: Array<{ code: string; supplier: string; days: number }>): string {
  const am = lang === "am";
  const lines = [`🚚 <b>${am ? "የዘገዩ እቃዎች" : "Goods are late"} — ${esc(branchName)}</b>`, ""];
  for (const o of orders.slice(0, 30)) {
    lines.push(
      am
        ? `• <b>${esc(o.code)}</b> ከ${esc(o.supplier)} — ${num(o.days)} ቀን ዘግይቷል`
        : `• <b>${esc(o.code)}</b> from ${esc(o.supplier)} — ${num(o.days)} ${o.days === 1 ? "day" : "days"} late`,
    );
  }
  lines.push("", am ? "አቅራቢውን ይደውሉ፣ ወይም እቃው ከመጣ ይቁጠሩት።" : "Call the supplier, or count the goods if they came.");
  return lines.join("\n");
}

/** Cleaning jobs nobody marked as done. */
export function housekeepingText(
  lang: Lang,
  branchName: string,
  day: Array<{ name: string; place: string | null }>,
  week: Array<{ name: string; place: string | null }>,
): string {
  const am = lang === "am";
  const lines = [`🧹 <b>${am ? "ያልተሰሩ የጽዳት ስራዎች" : "Cleaning not done"} — ${esc(branchName)}</b>`];
  const list = (title: string, jobs: typeof day) => {
    if (!jobs.length) return;
    lines.push("", `<b>${title}</b>`);
    for (const j of jobs.slice(0, 40)) lines.push(`• ${esc(j.name)}${j.place ? ` <i>(${esc(j.place)})</i>` : ""}`);
  };
  list(am ? "ዛሬ" : "Today", day);
  list(am ? "በዚህ ሳምንት" : "This week", week);
  return lines.join("\n");
}

/** A guest's transfer payment could not be checked. */
export function transferProblemText(
  lang: Lang,
  t: { branchName: string; place: Place | null; method: string | null; amount: number; reason: string | null; tries: number },
): string {
  const am = lang === "am";
  const where = t.place ? placeText(lang, t.place) : am ? "እንግዳ" : "A guest";
  const how = t.method === "cbe" ? "CBE" : t.method === "telebirr" ? "telebirr" : am ? "ዝውውር" : "transfer";
  const lines = [
    `💳 <b>${am ? "የዝውውር ክፍያ ችግር" : "Transfer payment problem"} — ${esc(t.branchName)}</b>`,
    am
      ? `${esc(where)}: በ${esc(how)} ${money(t.amount)} ለመክፈል ${num(t.tries)} ጊዜ ሞክሯል፤ ማረጋገጥ አልተቻለም።`
      : `${esc(where)}: tried ${num(t.tries)} times to pay ${money(t.amount)} by ${esc(how)}. We could not check it.`,
  ];
  if (t.reason) lines.push(`${am ? "ምክንያት" : "Why"}: <i>${esc(t.reason)}</i>`);
  lines.push(am ? "እባክዎ ሄደው ያግዟቸው።" : "Please go and help them.");
  return lines.join("\n");
}

/** Today's profit for the owner. */
export function profitText(
  lang: Lang,
  p: { branchName: string; when: string; sales: number; costs: number; profit: number; margin: number; low: boolean; target: number },
): string {
  const am = lang === "am";
  const lines = [
    `${p.low ? "⚠️" : "💰"} <b>${am ? "የዛሬ ትርፍ" : "Today's profit"} — ${esc(p.branchName)}</b>`,
    `<i>${esc(p.when)}</i>`,
    "",
    `${am ? "ጠቅላላ ሽያጭ" : "Total sales"}: ${money(p.sales)}`,
    `${am ? "ወጪዎች" : "Expenses"}: ${money(p.costs)}`,
    `${am ? "ትርፍ" : "Profit"}: <b>${money(p.profit)}</b> (${num(Math.round(p.margin * 10) / 10)}%)`,
  ];
  if (p.low) {
    lines.push(
      "",
      p.profit < 0
        ? am ? "⚠️ ዛሬ ኪሳራ ነው።" : "⚠️ Today is a loss."
        : am ? `⚠️ ትርፉ ከ${num(p.target)}% በታች ነው።` : `⚠️ Profit is below your ${num(p.target)}% target.`,
    );
  }
  return lines.join("\n");
}

/** People who owe money: late, or above the limit. */
export function debtsText(
  lang: Lang,
  branchName: string,
  people: Array<{ name: string; owes: number; days: number; late: boolean; over: boolean }>,
  lateDays: number,
): string {
  const am = lang === "am";
  const lines = [`📒 <b>${am ? "እዳዎች" : "Debts"} — ${esc(branchName)}</b>`, ""];
  for (const p of people.slice(0, 40)) {
    const why: string[] = [];
    if (p.late) why.push(am ? `ለ${num(p.days)} ቀን ዕዳ አለበት` : `owing for ${num(p.days)} days`);
    if (p.over) why.push(am ? "ከገደቡ በላይ" : "above your limit");
    lines.push(`• <b>${esc(p.name)}</b>: ${money(p.owes)} — ${why.join(", ")}`);
  }
  lines.push("", am ? `(ዘግይቷል = ከ${num(lateDays)} ቀን በላይ ዕዳ ያለበት)` : `(Late = owing for ${num(lateDays)} days or more)`);
  return lines.join("\n");
}

// ── Staff and kitchen ───────────────────────────────────────────────────────

function orderLines(lines: string[], items: OrderAlert["lines"]) {
  for (const l of items.slice(0, 40)) {
    lines.push(`• <b>${num(l.quantity)} × ${esc(l.name)}</b>`);
    if (l.note) lines.push(`   ↳ <i>${esc(l.note)}</i>`);
  }
  if (items.length > 40) lines.push(`… +${items.length - 40}`);
}

export function newQrOrderText(lang: Lang, o: OrderAlert): string {
  const am = lang === "am";
  const lines = [`🆕 <b>${am ? "አዲስ የQR ኦርደር" : "New QR order"}${o.orderNumber != null ? ` #${o.orderNumber}` : ""}</b> · ${esc(placeText(lang, o.place))}`];
  if (o.waiterName) lines.push(`${am ? "ዌይተር" : "Waiter"}: ${esc(o.waiterName)}`);
  lines.push("");
  orderLines(lines, o.lines);
  if (o.note) lines.push(`📝 <i>${esc(o.note)}</i>`);
  lines.push("", `${am ? "ጠቅላላ" : "Total"}: <b>${money(o.total)}</b>`);
  if (o.paidOnline) lines.push(am ? `✅ በኦንላይን ተከፍሏል (${esc(methodText(lang, o.paidOnline))})` : `✅ Paid online (${esc(methodText(lang, o.paidOnline))})`);
  return lines.join("\n");
}

export function kitchenTicketText(lang: Lang, o: OrderAlert, added: boolean): string {
  const am = lang === "am";
  const head = added
    ? `➕ <b>${am ? "ወደ" : "Added to"} ${esc(orderNo(lang, o.orderNumber))}${am ? " ተጨምሯል" : ""}</b> · ${esc(placeText(lang, o.place))}`
    : `🍳 <b>${esc(orderNo(lang, o.orderNumber))}</b> · ${esc(placeText(lang, o.place))}`;
  const lines = [head];
  if (o.waiterName) lines.push(`${am ? "ዌይተር" : "Waiter"}: ${esc(o.waiterName)}`);
  lines.push("");
  orderLines(lines, o.lines);
  if (o.note) lines.push(`📝 <i>${esc(o.note)}</i>`);
  return lines.join("\n");
}

// ── Owner's order record ────────────────────────────────────────────────────

/**
 * Every order, for the owner's own chat. A record that stays in Telegram even
 * after the order is cancelled or deleted in the app, so it says everything:
 * where, who, when, each line with its price, and the total.
 */
export function orderLogText(lang: Lang, o: OrderLogEntry, added: boolean): string {
  const am = lang === "am";
  const head = added
    ? `➕ <b>${am ? "ወደ" : "Added to"} ${esc(orderNo(lang, o.orderNumber))}${am ? " ተጨምሯል" : ""}</b> — ${esc(o.branchName)}`
    : `🧾 <b>${am ? "አዲስ" : "New"} ${esc(orderNo(lang, o.orderNumber))}</b> — ${esc(o.branchName)}`;
  const lines = [head];
  const who = o.waiterName ? ` · ${am ? "ዌይተር" : "Waiter"}: ${esc(o.waiterName)}` : "";
  lines.push(`${esc(placeText(lang, o.place))}${who}`);
  if (added && o.addedBy) lines.push(`${am ? "የጨመረው" : "Added by"}: ${esc(o.addedBy)}`);
  if (o.fromQr) lines.push(am ? "📱 የQR ኦርደር (እንግዳው ከስልኩ)" : "📱 QR order (the guest's phone)");
  lines.push(`🕒 ${esc(o.when)}`, "");
  // Telegram takes at most 4096 characters; a few dozen lines fit easily.
  for (const l of o.lines.slice(0, 40)) {
    lines.push(`• ${num(l.quantity)} × ${esc(l.name.slice(0, 60))} — ${money(l.amount)}`);
    if (l.note) lines.push(`   ↳ <i>${esc(l.note.slice(0, 80))}</i>`);
  }
  if (o.lines.length > 40) lines.push(`… +${o.lines.length - 40}`);
  if (o.note) lines.push(`📝 <i>${esc(o.note.slice(0, 300))}</i>`);
  lines.push("");
  if (added) lines.push(`${am ? "የተጨመረው" : "Added"}: <b>${money(o.lines.reduce((s, l) => s + l.amount, 0))}</b>`);
  lines.push(`${am ? (added ? "አሁን ጠቅላላ" : "ጠቅላላ") : added ? "Order total now" : "Total"}: <b>${money(o.total)}</b>`);
  if (o.cancelled) lines.push(am ? "❌ ይህ ኦርደር ተሰርዟል።" : "❌ This order is cancelled.");
  else if (o.paid) lines.push(am ? "✅ ተከፍሏል" : "✅ Paid");
  return lines.join("\n");
}

export function assistText(
  lang: Lang,
  a: { type: "call_waiter" | "request_bill"; place: Place; waiterName: string | null; orderNumbers: number[] },
): string {
  const am = lang === "am";
  const head =
    a.type === "request_bill"
      ? am ? `🧾 <b>${esc(placeText(lang, a.place))} ሂሳብ መክፈል ይፈልጋል</b>` : `🧾 <b>${esc(placeText(lang, a.place))} wants to pay</b>`
      : am ? `🔔 <b>${esc(placeText(lang, a.place))} ዌይተር እየጠራ ነው</b>` : `🔔 <b>${esc(placeText(lang, a.place))} is calling a waiter</b>`;
  const lines = [head];
  if (a.waiterName) lines.push(`${am ? "ዌይተር" : "Waiter"}: ${esc(a.waiterName)}`);
  if (a.orderNumbers.length) lines.push(`${am ? "ኦርደሮች" : "Orders"}: ${a.orderNumbers.map((n) => `#${n}`).join(", ")}`);
  return lines.join("\n");
}

export function assistTakenText(lang: Lang, original: string, who: string): string {
  return `${original}\n\n🙋 ${lang === "am" ? `<b>${esc(who)}</b> እየሄደ ነው።` : `<b>${esc(who)}</b> is going.`}`;
}

export function lateOrdersText(lang: Lang, branchName: string, orders: OpenOrder[]): string {
  const am = lang === "am";
  const lines = [`⏰ <b>${am ? "ረጅም ጊዜ የጠበቁ ኦርደሮች" : "Orders waiting too long"} — ${esc(branchName)}</b>`, ""];
  for (const o of orders) {
    const who = o.waiterName ? ` · ${esc(o.waiterName)}` : "";
    lines.push(`• ${esc(orderNo(lang, o.orderNumber))} · ${esc(placeText(lang, o.place))} · ${minutes(lang, o.minutes)}${who}`);
  }
  return lines.join("\n");
}

// ── Bot chat ────────────────────────────────────────────────────────────────

export const BOT_TEXT = {
  en: {
    imGoing: "🙋 I'm going",
    approve: "✅ Approve",
    reject: "❌ Reject",
    alreadyHandled: "Someone already handled this.",
    notAllowed: "You can't do this. Ask the owner.",
    notLinkedHere: "This chat is not connected. Open Settings → Telegram in your dashboard and press Connect.",
    hello:
      "👋 Hello! This bot sends alerts to cafés that use QR Café.\n\nTo connect, open <b>Settings → Telegram</b> in your dashboard and press <b>Connect my Telegram</b>.",
    codeBad: "This link has expired or was already used. Make a new one in the dashboard: <b>Settings → Telegram</b>.",
    codeNeedsPrivate: "This link is for your own chat with the bot. Open it on your phone and press <b>Start</b>.",
    codeNeedsGroup:
      "This link is for a group. In the dashboard, use <b>Add to a group</b>, then choose the group.",
    connectedPerson: (biz: string, scope: string) =>
      `✅ <b>Connected.</b>\nYou will get alerts for <b>${esc(biz)}</b> (${esc(scope)}).\n\nType /help to see what you can ask.`,
    connectedStaff: (branch: string) =>
      `✅ <b>This group is now the staff group for ${esc(branch)}.</b>\nIt will get new QR orders and “Call waiter” requests.`,
    connectedKitchen: (branch: string, sections: string) =>
      `✅ <b>This group now gets what to make at ${esc(branch)}.</b>\nSections: ${esc(sections)}`,
    allSections: "all",
    everyBranch: "every branch",
    helpPerson:
      "<b>What you can ask</b>\n/today — sales so far today\n/yesterday — yesterday's sales\n/week — this week\n/month — this month\n/branches — today, branch by branch\n/stock — items that are low\n/open — orders not paid yet\n/language — English or አማርኛ\n/stop — stop getting alerts",
    helpGroup:
      "This group gets alerts from QR Café.\nThe owner changes them in the dashboard: <b>Settings → Telegram</b>.\nA group admin can type /stop to turn them off.",
    stopped: "You won't get alerts any more. To connect again, use the dashboard.",
    stoppedGroup: "This group won't get alerts any more.",
    onlyAdmins: "Only a group admin can do this.",
    unknown: "I don't know that one. Type /help to see what you can ask.",
    noReports: "You can't see sales. Ask the owner.",
    noStock: "You can't see stock. Ask the owner.",
    chooseLanguage: "Choose a language:",
    languageSet: "Language: English",
    today: "Today so far",
    yesterday: "Yesterday",
    thisWeek: "This week",
    thisMonth: "This month",
    daily: "Daily report",
    test: "👋 Test message from QR Café. Telegram alerts are working.",
    removed: (biz: string) => `This chat will no longer get alerts from <b>${esc(biz)}</b>.`,
    noBranch: "This business has no branch yet.",
    working: "One moment…",
  },
  am: {
    imGoing: "🙋 እኔ እሄዳለሁ",
    approve: "✅ ፍቀድ",
    reject: "❌ አትፍቀድ",
    alreadyHandled: "ይህ ቀድሞ ተስተናግዷል።",
    notAllowed: "ይህን ማድረግ አይችሉም። ባለቤቱን ይጠይቁ።",
    notLinkedHere: "ይህ ቻት አልተገናኘም። በዳሽቦርዱ ውስጥ ሴቲንግ → ቴሌግራም ከፍተው <b>ቴሌግራሜን አገናኝ</b> ይጫኑ።",
    hello:
      "👋 ሰላም! ይህ ቦት QR Café ለሚጠቀሙ ካፌዎች ማሳወቂያ ይልካል።\n\nለመገናኘት በዳሽቦርዱ <b>ሴቲንግ → ቴሌግራም</b> ከፍተው <b>ቴሌግራሜን አገናኝ</b> ይጫኑ።",
    codeBad: "ይህ ሊንክ ጊዜው አልፏል ወይም ተጠቅመውበታል። በዳሽቦርዱ አዲስ ይስሩ፦ <b>ሴቲንግ → ቴሌግራም</b>።",
    codeNeedsPrivate: "ይህ ሊንክ ከቦቱ ጋር ላለዎት የግል ቻት ነው። በስልክዎ ከፍተው <b>Start</b> ይጫኑ።",
    codeNeedsGroup: "ይህ ሊንክ ለግሩፕ ነው። በዳሽቦርዱ <b>ወደ ግሩፕ ጨምር</b> ተጠቅመው ግሩፑን ይምረጡ።",
    connectedPerson: (biz: string, scope: string) =>
      `✅ <b>ተገናኝቷል።</b>\nለ<b>${esc(biz)}</b> (${esc(scope)}) ማሳወቂያ ይደርስዎታል።\n\nምን መጠየቅ እንደሚችሉ ለማየት /help ይጻፉ።`,
    connectedStaff: (branch: string) =>
      `✅ <b>ይህ ግሩፕ የ${esc(branch)} የሰራተኞች ግሩፕ ሆኗል።</b>\nአዲስ የQR ኦርደሮች እና “ዌይተር ጥሪ” ይደርሱታል።`,
    connectedKitchen: (branch: string, sections: string) =>
      `✅ <b>ይህ ግሩፕ በ${esc(branch)} የሚሰራውን ይቀበላል።</b>\nክፍሎች፦ ${esc(sections)}`,
    allSections: "ሁሉም",
    everyBranch: "ሁሉም ቅርንጫፎች",
    helpPerson:
      "<b>መጠየቅ የሚችሉት</b>\n/today — የዛሬ ሽያጭ\n/yesterday — የትናንት ሽያጭ\n/week — የዚህ ሳምንት\n/month — የዚህ ወር\n/branches — ዛሬ በየቅርንጫፉ\n/stock — ዝቅ ያሉ እቃዎች\n/open — ያልተከፈሉ ኦርደሮች\n/language — English ወይም አማርኛ\n/stop — ማሳወቂያ አቁም",
    helpGroup:
      "ይህ ግሩፕ ከQR Café ማሳወቂያ ይቀበላል።\nባለቤቱ በዳሽቦርዱ ይቀይራቸዋል፦ <b>ሴቲንግ → ቴሌግራም</b>።\nየግሩፑ አድሚን /stop ብሎ ማቆም ይችላል።",
    stopped: "ከአሁን በኋላ ማሳወቂያ አይደርስዎትም። እንደገና ለመገናኘት ዳሽቦርዱን ይጠቀሙ።",
    stoppedGroup: "ይህ ግሩፕ ከአሁን በኋላ ማሳወቂያ አይደርሰውም።",
    onlyAdmins: "ይህን ማድረግ የሚችለው የግሩፑ አድሚን ብቻ ነው።",
    unknown: "ይህን አላውቅም። ምን መጠየቅ እንደሚችሉ ለማየት /help ይጻፉ።",
    noReports: "ሽያጭ ማየት አይችሉም። ባለቤቱን ይጠይቁ።",
    noStock: "እቃ ማየት አይችሉም። ባለቤቱን ይጠይቁ።",
    chooseLanguage: "ቋንቋ ይምረጡ፦",
    languageSet: "ቋንቋ፦ አማርኛ",
    today: "የዛሬ ሽያጭ",
    yesterday: "ትናንት",
    thisWeek: "ይህ ሳምንት",
    thisMonth: "ይህ ወር",
    daily: "የዕለቱ ሪፖርት",
    test: "👋 ከQR Café የሙከራ መልእክት። የቴሌግራም ማሳወቂያዎች እየሰሩ ነው።",
    removed: (biz: string) => `ይህ ቻት ከ<b>${esc(biz)}</b> ማሳወቂያ አይቀበልም።`,
    noBranch: "ይህ ድርጅት ገና ቅርንጫፍ የለውም።",
    working: "ትንሽ ይጠብቁ…",
  },
} as const;

export function bot(lang: Lang) {
  return BOT_TEXT[lang];
}
