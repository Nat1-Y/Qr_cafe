import { apiFetch } from "./api";

// Waiter wallet: money a waiter gets for each item they sell (set by the
// owner per menu item), counted when the cashier marks the order paid.

export type WalletWaiter = {
  id: string;
  name: string;
  role: string;
  phone: string | null;
  active: boolean;
  earned_total: number;
  paid_total: number;
  balance: number;
  earned_today: number;
  last_paid_at: string | null;
};

export type WalletOverview = {
  today: string;
  waiters: WalletWaiter[];
  totals: { balance: number; earned_today: number; paid_this_month: number };
  has_rewards: boolean;
};

export type WalletPayout = { id: string; amount: number; paid_at: string; by_name: string | null; note: string | null };

export type WalletDetail = {
  today: string;
  from: string;
  to: string;
  balance: number;
  earned_total: number;
  paid_total: number;
  earned_today: number;
  earned_in_range: number;
  items: { id: string | null; name: string; qty: number; earned: number }[];
  payouts: WalletPayout[];
};

export type RewardItem = {
  id: string;
  name: string;
  category: string | null;
  price: number;
  available: boolean;
  reward: number;
};

export type RewardList = { today: string; since: string | null; items: RewardItem[] };

const qs = (p: Record<string, string | undefined>) => {
  const e = Object.entries(p).filter(([, v]) => v);
  return e.length ? "?" + e.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join("&") : "";
};

export const WaiterWallet = {
  overview: (): Promise<WalletOverview> => apiFetch("/waiter-wallet").then((d) => d.data),
  waiter: (id: string, from?: string, to?: string): Promise<WalletDetail> =>
    apiFetch(`/waiter-wallet/waiters/${id}${qs({ from, to })}`).then((d) => d.data),
  pay: (id: string, body: { amount: number; note?: string }): Promise<{ balance: number }> =>
    apiFetch(`/waiter-wallet/waiters/${id}/payouts`, { method: "POST", body: JSON.stringify(body) }).then((d) => d.data),
  undoPay: (payoutId: string) => apiFetch(`/waiter-wallet/payouts/${payoutId}`, { method: "DELETE" }),
  rewards: (): Promise<RewardList> => apiFetch("/waiter-wallet/rewards").then((d) => d.data),
  saveRewards: (rewards: Record<string, number | string>): Promise<RewardList> =>
    apiFetch("/waiter-wallet/rewards", { method: "PUT", body: JSON.stringify({ rewards }) }).then((d) => d.data),
};

/** Local days for the period pills. */
export type Period = "today" | "week" | "month";

export function periodRange(period: Period, today: string): { from: string; to: string } {
  const [y, m, d] = today.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  if (period === "today") return { from: today, to: today };
  if (period === "month") return { from: today.slice(0, 8) + "01", to: today };
  // Week starts on Monday.
  const back = (base.getUTCDay() + 6) % 7;
  const from = new Date(base.getTime() - back * 86_400_000).toISOString().slice(0, 10);
  return { from, to: today };
}

export const periodLabel: Record<Period, string> = { today: "Today", week: "This week", month: "This month" };
