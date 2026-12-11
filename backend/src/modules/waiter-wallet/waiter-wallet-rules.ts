// Waiter wallet: the owner sets how much money a waiter gets for each menu
// item they sell (Example: 1 beer = 2 birr). When the cashier marks the order
// as paid, that money shows in the waiter's wallet. The owner pays the
// waiters out and writes each payment down.
//
// Stored per branch in two system_settings keys (no new tables):
//   - REWARDS_KEY: every saved list of "money per item" with the day it starts.
//     A change counts from the day it is saved, so money already earned never
//     changes under anyone.
//   - PAYOUTS_KEY: the money the owner has paid to each waiter.
//
// Pure functions only — the service does the reading and writing.

export const REWARDS_KEY = "waiter_wallet_rewards";
export const PAYOUTS_KEY = "waiter_wallet_payouts";

/** Most money for one item (birr). */
export const MAX_REWARD = 100_000;
/** Most money in one payout (birr). */
export const MAX_PAYOUT = 10_000_000;
/** How many old lists / payouts we keep. */
const MAX_VERSIONS = 400;
const MAX_PAYOUTS = 20_000;
const MAX_NOTE = 200;

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** menu item id → birr the waiter gets for one sold. */
export type Rewards = Record<string, number>;

export interface RewardVersion {
  /** First local day (YYYY-MM-DD) this list counts for. */
  from: string;
  rewards: Rewards;
}

export interface RewardStore {
  versions: RewardVersion[];
}

export interface Payout {
  id: string;
  waiter_id: string;
  amount: number;
  /** ISO time it was paid. */
  paid_at: string;
  by_id: string | null;
  by_name: string | null;
  note: string | null;
}

export class WalletInputError extends Error {}

function cleanRewardMap(raw: unknown): Rewards {
  const out: Rewards = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const amount = Number(value);
    if (UUID_RE.test(id) && Number.isFinite(amount) && amount > 0) out[id.toLowerCase()] = round2(amount);
  }
  return out;
}

/** Read the stored lists. Anything broken or missing means "no money set yet". */
export function parseRewards(raw: string | null | undefined): RewardStore {
  if (!raw) return { versions: [] };
  try {
    const data = JSON.parse(raw);
    const versions = (Array.isArray(data?.versions) ? data.versions : [])
      .filter((v: any) => v && typeof v.from === "string" && DAY_RE.test(v.from))
      .map((v: any) => ({ from: v.from, rewards: cleanRewardMap(v.rewards) }))
      .sort((a: RewardVersion, b: RewardVersion) => a.from.localeCompare(b.from));
    return { versions };
  } catch {
    return { versions: [] };
  }
}

/** The list that counts on a local day. Days before the first save earn nothing. */
export function rewardsForDay(store: RewardStore, day: string): Rewards {
  let found: Rewards = {};
  for (const v of store.versions) {
    if (v.from <= day) found = v.rewards;
    else break;
  }
  return found;
}

/** Check what the owner typed: { [menuItemId]: birr }. Empty or 0 means "nothing for this item". */
export function cleanRewards(input: unknown): Rewards {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new WalletInputError("Send the money for each item.");
  }
  const out: Rewards = {};
  for (const [id, value] of Object.entries(input as Record<string, unknown>)) {
    if (!UUID_RE.test(id)) throw new WalletInputError("One of the items is not on the menu.");
    if (value === "" || value == null) continue;
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0) throw new WalletInputError("Money for an item must be 0 or more.");
    if (amount > MAX_REWARD) throw new WalletInputError(`Money for one item can't be more than ${MAX_REWARD} birr.`);
    if (amount > 0) out[id.toLowerCase()] = round2(amount);
  }
  return out;
}

/** Add a list that counts from `today`. A second save on the same day replaces that day's list. */
export function withNewRewards(store: RewardStore, today: string, rewards: Rewards): RewardStore {
  const kept = store.versions.filter((v) => v.from < today);
  return { versions: [...kept, { from: today, rewards }].slice(-MAX_VERSIONS) };
}

/**
 * Flat rows for SQL: each item's money and the days it counts for
 * (`to` is the day before the next list starts; null = until now).
 */
export function rewardPeriods(store: RewardStore): { item: string; reward: number; from: string; to: string | null }[] {
  const rows: { item: string; reward: number; from: string; to: string | null }[] = [];
  store.versions.forEach((v, i) => {
    const next = store.versions[i + 1];
    const to = next ? dayBefore(next.from) : null;
    if (to !== null && to < v.from) return;
    for (const [item, reward] of Object.entries(v.rewards)) {
      if (reward > 0) rows.push({ item, reward, from: v.from, to });
    }
  });
  return rows;
}

export function dayBefore(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) - 86_400_000).toISOString().slice(0, 10);
}

/** Read the stored payouts. Broken rows are left out. */
export function parsePayouts(raw: string | null | undefined): Payout[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    return (Array.isArray(data?.payouts) ? data.payouts : [])
      .filter(
        (p: any) =>
          p &&
          typeof p.id === "string" &&
          typeof p.waiter_id === "string" &&
          Number.isFinite(Number(p.amount)) &&
          typeof p.paid_at === "string",
      )
      .map((p: any) => ({
        id: p.id,
        waiter_id: p.waiter_id,
        amount: round2(Number(p.amount)),
        paid_at: p.paid_at,
        by_id: typeof p.by_id === "string" ? p.by_id : null,
        by_name: typeof p.by_name === "string" ? p.by_name : null,
        note: typeof p.note === "string" ? p.note : null,
      }));
  } catch {
    return [];
  }
}

export function serializePayouts(payouts: Payout[]): string {
  return JSON.stringify({ payouts: payouts.slice(-MAX_PAYOUTS) });
}

/** Check a payout the owner typed. `balance` is what the waiter has now. */
export function cleanPayout(input: any, balance: number): { amount: number; note: string | null } {
  const raw = input?.amount;
  const amount = Number(raw);
  if (raw === "" || raw == null || !Number.isFinite(amount) || amount <= 0) {
    throw new WalletInputError("Enter how much you paid.");
  }
  if (amount > MAX_PAYOUT) throw new WalletInputError("That number is too big.");
  if (round2(amount) > round2(balance)) {
    throw new WalletInputError(`You can pay up to ${round2(balance)} birr. That is all the wallet has.`);
  }
  const note = String(input?.note ?? "").trim().replace(/\s+/g, " ");
  if (note.length > MAX_NOTE) throw new WalletInputError(`Keep the note under ${MAX_NOTE} letters.`);
  return { amount: round2(amount), note: note || null };
}

/** Sum of payouts per waiter. */
export function paidByWaiter(payouts: Payout[]): Map<string, { total: number; last: string | null }> {
  const out = new Map<string, { total: number; last: string | null }>();
  for (const p of payouts) {
    const cur = out.get(p.waiter_id) ?? { total: 0, last: null };
    cur.total = round2(cur.total + p.amount);
    if (!cur.last || p.paid_at > cur.last) cur.last = p.paid_at;
    out.set(p.waiter_id, cur);
  }
  return out;
}
