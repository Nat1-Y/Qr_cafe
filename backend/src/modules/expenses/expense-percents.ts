// Cost percents: a list like "Rent 5%, Salaries 15%" that is taken from each
// day's sales to show the owner's profit for that day.
//
// Stored per branch as ONE system_settings key holding every saved list with
// the day it started. A change counts from the day it is saved, so past days
// keep the percents they had (old reports don't change under you).
//
// Pure functions only — the service does the reading and writing.

export const PERCENTS_SETTING_KEY = "expense_percent_rules";

export const MAX_RULES = 30;
export const MAX_NAME = 60;
/** How many old lists we keep (one per day it was changed). */
const MAX_VERSIONS = 400;
/** The day the starting list counts from (before any save). */
const BEGINNING = "2000-01-01";

export interface PercentRule {
  id: string;
  name: string;
  /** 0–100, up to 2 decimals. */
  percent: number;
}

export interface PercentVersion {
  /** First local day (YYYY-MM-DD) this list counts for. */
  from: string;
  rules: PercentRule[];
}

export interface PercentStore {
  versions: PercentVersion[];
}

/** The owner's starting list (their own numbers). */
export const DEFAULT_RULES: PercentRule[] = [
  { id: "rent", name: "Rent", percent: 5 },
  { id: "salaries", name: "Salaries", percent: 15 },
  { id: "power-water", name: "Power and water", percent: 2 },
  { id: "bank", name: "Bank", percent: 1 },
  { id: "repairs", name: "Repairs", percent: 2 },
  { id: "other", name: "Other", percent: 3 },
];

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const round2 = (n: number) => Math.round(n * 100) / 100;

export const totalPercent = (rules: PercentRule[]) => round2(rules.reduce((s, r) => s + r.percent, 0));

/** Read the stored value. Anything broken or missing gives the starting list. */
export function parseStore(raw: string | null | undefined): PercentStore {
  const fallback: PercentStore = { versions: [{ from: BEGINNING, rules: DEFAULT_RULES }] };
  if (!raw) return fallback;
  try {
    const data = JSON.parse(raw);
    const versions: PercentVersion[] = (Array.isArray(data?.versions) ? data.versions : [])
      .filter((v: any) => v && typeof v.from === "string" && DAY_RE.test(v.from) && Array.isArray(v.rules))
      .map((v: any) => ({
        from: v.from,
        rules: v.rules
          .filter((r: any) => r && typeof r.name === "string" && Number.isFinite(Number(r.percent)))
          .map((r: any, i: number) => ({
            id: typeof r.id === "string" && r.id ? r.id : `rule-${i + 1}`,
            name: r.name,
            percent: Number(r.percent),
          })),
      }))
      .sort((a: PercentVersion, b: PercentVersion) => a.from.localeCompare(b.from));
    return versions.length ? { versions } : fallback;
  } catch {
    return fallback;
  }
}

/** The list that counts on a local day. Days before the first save use the first list. */
export function rulesForDay(store: PercentStore, day: string): PercentRule[] {
  let found = store.versions[0]?.rules ?? DEFAULT_RULES;
  for (const v of store.versions) {
    if (v.from <= day) found = v.rules;
    else break;
  }
  return found;
}

export class PercentInputError extends Error {}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "cost";

/** Check and clean what the owner typed. Throws PercentInputError with a plain message. */
export function cleanRules(input: unknown): PercentRule[] {
  if (!Array.isArray(input)) throw new PercentInputError("Send the list of costs.");
  if (input.length > MAX_RULES) throw new PercentInputError(`You can have up to ${MAX_RULES} costs.`);

  const seenNames = new Set<string>();
  const seenIds = new Set<string>();
  const rules: PercentRule[] = [];

  for (const raw of input as any[]) {
    const name = String(raw?.name ?? "").trim().replace(/\s+/g, " ");
    if (!name) throw new PercentInputError("Every cost needs a name.");
    if (name.length > MAX_NAME) throw new PercentInputError(`Keep each name under ${MAX_NAME} letters.`);
    const key = name.toLowerCase();
    if (seenNames.has(key)) throw new PercentInputError(`"${name}" is in the list two times.`);
    seenNames.add(key);

    const percent = Number(raw?.percent);
    if (raw?.percent === "" || raw?.percent == null || !Number.isFinite(percent)) {
      throw new PercentInputError(`Enter a percent for "${name}".`);
    }
    if (percent < 0 || percent > 100) throw new PercentInputError(`The percent for "${name}" must be from 0 to 100.`);

    // Keep the id the page sent (so a renamed cost stays the same cost);
    // make one from the name for new rows.
    let id = typeof raw?.id === "string" && /^[\p{L}\p{N}-]{1,48}$/u.test(raw.id) ? raw.id : slug(name);
    while (seenIds.has(id)) id = `${id}-2`;
    seenIds.add(id);

    rules.push({ id, name, percent: round2(percent) });
  }

  if (totalPercent(rules) > 100) {
    throw new PercentInputError("All the percents together are more than 100%. Make some smaller.");
  }
  return rules;
}

/** Add a list that counts from `today`. A second save on the same day replaces that day's list. */
export function withNewRules(store: PercentStore, today: string, rules: PercentRule[]): PercentStore {
  const kept = store.versions.filter((v) => v.from < today);
  // Before the first real save, the starting list keeps counting for past
  // days, so old reports look the same as they did.
  const versions = [...kept, { from: today, rules }];
  return { versions: versions.slice(-MAX_VERSIONS) };
}

export interface CostLine {
  id: string;
  name: string;
  percent: number;
  amount: number;
}

export interface DayProfit {
  date: string;
  orders: number;
  sales: number;
  unpaid: number;
  costs: CostLine[];
  percent_total: number;
  percent_costs: number;
  /** Expenses written down by hand on the Expenses page that day. */
  written_expenses: number;
  profit: number;
}

export function dayProfit(
  date: string,
  sales: number,
  orders: number,
  unpaid: number,
  written: number,
  rules: PercentRule[],
): DayProfit {
  const costs = rules.map((r) => ({ id: r.id, name: r.name, percent: r.percent, amount: round2((sales * r.percent) / 100) }));
  const percentCosts = round2(costs.reduce((s, c) => s + c.amount, 0));
  return {
    date,
    orders,
    sales: round2(sales),
    unpaid: round2(unpaid),
    costs,
    percent_total: totalPercent(rules),
    percent_costs: percentCosts,
    written_expenses: round2(written),
    profit: round2(sales - percentCosts - written),
  };
}

/** Every local day from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const end = Date.UTC(ty, tm - 1, td);
  for (let t = Date.UTC(fy, fm - 1, fd); t <= end; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** Add up the days: cost lines with the same id (or name) are joined. */
export function sumDays(days: DayProfit[]) {
  const lines = new Map<string, CostLine>();
  let sales = 0;
  let orders = 0;
  let unpaid = 0;
  let percentCosts = 0;
  let written = 0;
  let profit = 0;
  for (const d of days) {
    sales += d.sales;
    orders += d.orders;
    unpaid += d.unpaid;
    percentCosts += d.percent_costs;
    written += d.written_expenses;
    profit += d.profit;
    for (const c of d.costs) {
      const key = c.id || c.name.toLowerCase();
      const line = lines.get(key);
      if (line) {
        line.amount = round2(line.amount + c.amount);
        line.name = c.name; // newest name wins
      } else lines.set(key, { ...c });
    }
  }
  // Over many days a percent may have changed, so show the real share of all
  // the sales (the same number when it never changed).
  if (sales > 0) for (const line of lines.values()) line.percent = round2((line.amount / sales) * 100);
  const withSales = days.filter((d) => d.sales > 0);
  const best = withSales.reduce<DayProfit | null>((b, d) => (!b || d.profit > b.profit ? d : b), null);
  return {
    orders,
    sales: round2(sales),
    unpaid: round2(unpaid),
    costs: [...lines.values()],
    percent_costs: round2(percentCosts),
    written_expenses: round2(written),
    profit: round2(profit),
    days_with_sales: withSales.length,
    average_profit: withSales.length ? round2(profit / withSales.length) : 0,
    best_day: best ? { date: best.date, profit: best.profit, sales: best.sales } : null,
  };
}
