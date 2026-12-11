// Settings › Telegram: types and calls for /api/telegram (see the backend's
// modules/telegram). The alert labels come from the server, so the page and
// the bot always agree on what each alert is.
import { apiFetch } from "./api";

export type LinkKind = "person" | "staff_group" | "kitchen_group";
export type Lang = "en" | "am";

export interface TelegramSettings {
  reportTime: string;
  openFrom: string;
  openUntil: string;
  voidMinAmount: number;
  voidManyCount: number;
  expenseMinAmount: number;
  lateOrderMinutes: number;
  deviceOfflineMinutes: number;
  /** When to check the cleaning list ("HH:MM"). */
  housekeepingTime: string;
  /** Profit margin (%) below this is marked as low. */
  profitMinMargin: number;
  /** Tell me when one person owes more than this (ETB). 0 = off. */
  debtMaxAmount: number;
}

export interface AlertInfo {
  id: string;
  label: string;
  description: string;
  owner_only: boolean;
}

export interface TelegramLink {
  id: string;
  kind: LinkKind;
  chat_title: string | null;
  language: Lang;
  alerts: Record<string, boolean>;
  sections: string[];
  is_active: boolean;
  last_error: string | null;
  branch_id: string | null;
  all_branches: boolean;
  person: { id: string; name: string; role: string | null } | null;
  mine: boolean;
  can_edit: boolean;
  created_at: string;
  last_sent_at: string | null;
}

export interface TelegramOverview {
  bot: { ready: boolean; username: string | null };
  branch: { id: string; name: string } | null;
  can_connect_self: boolean;
  is_owner: boolean;
  me_link_id: string | null;
  settings: TelegramSettings;
  alerts: Array<{ kind: LinkKind; alerts: AlertInfo[] }>;
  sections: Array<{ slug: string; name: string }>;
  links: TelegramLink[];
}

export interface ConnectLink {
  url: string;
  code: string;
  expires_at: string;
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const Telegram = {
  get: () => apiFetch<{ data: TelegramOverview }>("/telegram").then((d) => d.data),
  saveSettings: (patch: Partial<TelegramSettings>) =>
    apiFetch<{ data: { settings: TelegramSettings } }>("/telegram/settings", json("PUT", patch)).then((d) => d.data.settings),
  connect: (kind: LinkKind) => apiFetch<{ data: ConnectLink }>("/telegram/connect", json("POST", { kind })).then((d) => d.data),
  update: (id: string, patch: { alerts?: Record<string, boolean>; sections?: string[]; language?: Lang; is_active?: boolean }) =>
    apiFetch<{ data: { link: TelegramLink } }>(`/telegram/links/${id}`, json("PATCH", patch)).then((d) => d.data.link),
  remove: (id: string) => apiFetch(`/telegram/links/${id}`, { method: "DELETE" }),
  test: (id: string) =>
    apiFetch<{ data: { ok: boolean; message: string } }>(`/telegram/links/${id}/test`, { method: "POST" }).then((d) => d.data),
};

/** The questions people can ask the bot (same list as the bot's own menu). */
export const BOT_COMMANDS: Array<[string, string]> = [
  ["/today", "Sales so far today"],
  ["/yesterday", "Yesterday's sales"],
  ["/week", "This week, from Monday"],
  ["/month", "This month, from the 1st"],
  ["/branches", "Today, branch by branch"],
  ["/stock", "Items that are low"],
  ["/open", "Orders not paid yet"],
  ["/language", "English or አማርኛ"],
  ["/stop", "Stop getting alerts"],
];
