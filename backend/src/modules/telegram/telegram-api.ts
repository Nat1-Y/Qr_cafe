import { Injectable, Logger } from "@nestjs/common";

// The small part of the Telegram Bot API this system uses, over plain fetch.
// https://core.telegram.org/bots/api
//
// Sending goes through one queue that respects Telegram's limits (about 30
// messages a second in total, and 20 a minute into one group), waits when
// Telegram says "too many requests", and never throws into the caller: every
// call answers with { ok, ... } instead.

export interface InlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface SendOptions {
  /** Rows of buttons under the message. */
  buttons?: InlineButton[][];
  /** Send without a sound (night alerts, reports). */
  silent?: boolean;
}

export interface ApiResult<T = unknown> {
  ok: boolean;
  result?: T;
  /** Telegram's error text, or ours when the call never reached Telegram. */
  description?: string;
  error_code?: number;
  /** The chat moved: a group became a supergroup with this new id. */
  migrateTo?: string;
  /** The chat is gone for us (bot blocked, removed, chat deleted). */
  chatGone?: boolean;
}

export interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export interface TelegramChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
  title?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  date: number;
  text?: string;
  migrate_to_chat_id?: number;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
  my_chat_member?: {
    chat: TelegramChat;
    from: TelegramUser;
    new_chat_member: { status: string; user: TelegramUser };
  };
}

const CALL_TIMEOUT_MS = 15_000;
// Gaps between sends: across all chats, and into one group (20 a minute).
const GLOBAL_GAP_MS = 40;
const GROUP_GAP_MS = 3_100;
const MAX_TOO_MANY_WAITS = 3;

/** Telegram allows 4096 characters in one message. */
export const MAX_MESSAGE_LENGTH = 4096;

function apiBase(): string {
  return (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/+$/, "");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A group or supergroup id is negative; a person's is positive. */
export function isGroupChatId(chatId: string | number): boolean {
  return String(chatId).startsWith("-");
}

@Injectable()
export class TelegramApi {
  private readonly logger = new Logger(TelegramApi.name);
  private token: string | null = null;
  private readonly chains = new Map<string, Promise<unknown>>();
  private nextGlobalSlot = 0;
  private readonly lastGroupSendAt = new Map<string, number>();

  /** The bot token in use (null = Telegram is not set up). */
  setToken(token: string | null) {
    this.token = token && token.trim() ? token.trim() : null;
  }

  hasToken(): boolean {
    return this.token != null;
  }

  /** One Bot API call. `token` overrides the saved one (testing a new token). */
  async call<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    opts: { token?: string; timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<ApiResult<T>> {
    const token = opts.token ?? this.token;
    if (!token) return { ok: false, description: "Telegram is not set up." };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? CALL_TIMEOUT_MS);
    opts.signal?.addEventListener("abort", () => controller.abort(), { once: true });
    try {
      const res = await fetch(`${apiBase()}/bot${token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => null)) as
        | (ApiResult<T> & { parameters?: { retry_after?: number; migrate_to_chat_id?: number } })
        | null;
      if (!body) return { ok: false, error_code: res.status, description: `Telegram answered ${res.status}.` };
      const out: ApiResult<T> & { retryAfter?: number } = {
        ok: !!body.ok,
        result: body.result,
        description: body.description,
        error_code: body.error_code,
      };
      if (body.parameters?.migrate_to_chat_id) out.migrateTo = String(body.parameters.migrate_to_chat_id);
      if (body.parameters?.retry_after) out.retryAfter = body.parameters.retry_after;
      if (!out.ok && isChatGone(out)) out.chatGone = true;
      return out;
    } catch (err) {
      const aborted = (err as Error)?.name === "AbortError";
      return { ok: false, description: aborted ? "Telegram did not answer in time." : `Could not reach Telegram: ${(err as Error)?.message}` };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Send one message (HTML). Queued behind every other send so Telegram's
   * limits are kept; waits and tries again when Telegram says to slow down.
   */
  sendMessage(chatId: string, html: string, opts: SendOptions = {}): Promise<ApiResult<TelegramMessage>> {
    const params: Record<string, unknown> = {
      chat_id: chatId,
      text: clip(html),
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      disable_notification: !!opts.silent,
    };
    if (opts.buttons?.length) params.reply_markup = { inline_keyboard: opts.buttons };
    return this.enqueue(chatId, () => this.call<TelegramMessage>("sendMessage", params));
  }

  editMessage(chatId: string, messageId: number, html: string, buttons?: InlineButton[][]) {
    const params: Record<string, unknown> = {
      chat_id: chatId,
      message_id: messageId,
      text: clip(html),
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: buttons ?? [] },
    };
    return this.enqueue(chatId, () => this.call<TelegramMessage>("editMessageText", params));
  }

  answerCallback(callbackId: string, text?: string, alert = false) {
    return this.call("answerCallbackQuery", {
      callback_query_id: callbackId,
      ...(text ? { text, show_alert: alert } : {}),
    });
  }

  /**
   * Messages to one chat go out in order, one after another; different chats
   * don't wait for each other (a busy group never holds up an owner's alert),
   * apart from a small shared gap that keeps the total under Telegram's limit.
   */
  private enqueue<T>(chatId: string, fn: () => Promise<ApiResult<T> & { retryAfter?: number }>): Promise<ApiResult<T>> {
    const run = async (): Promise<ApiResult<T>> => {
      for (let attempt = 0; ; attempt++) {
        if (isGroupChatId(chatId)) {
          const wait = (this.lastGroupSendAt.get(chatId) ?? 0) + GROUP_GAP_MS - Date.now();
          if (wait > 0) await sleep(wait);
        }
        // Reserve the next shared slot before waiting for it.
        const slot = Math.max(Date.now(), this.nextGlobalSlot);
        this.nextGlobalSlot = slot + GLOBAL_GAP_MS;
        if (slot > Date.now()) await sleep(slot - Date.now());
        if (isGroupChatId(chatId)) this.lastGroupSendAt.set(chatId, Date.now());
        const res = await fn();
        if (!res.ok && res.error_code === 429 && attempt < MAX_TOO_MANY_WAITS) {
          const secs = Math.min(Math.max(res.retryAfter ?? 1, 1), 60);
          this.logger.warn(`Telegram asked us to slow down; waiting ${secs}s`);
          await sleep(secs * 1000);
          continue;
        }
        const { retryAfter: _r, ...rest } = res;
        return rest;
      }
    };
    const previous = this.chains.get(chatId) ?? Promise.resolve();
    const next = previous.then(run, run);
    const tail = next.catch(() => undefined);
    this.chains.set(chatId, tail);
    // Forget a chat's chain once it is idle, so the map stays small.
    void tail.then(() => {
      if (this.chains.get(chatId) === tail) this.chains.delete(chatId);
    });
    if (this.lastGroupSendAt.size > 1000) {
      const cutoff = Date.now() - GROUP_GAP_MS;
      for (const [id, at] of this.lastGroupSendAt) if (at < cutoff) this.lastGroupSendAt.delete(id);
    }
    return next;
  }
}

function isChatGone(res: ApiResult): boolean {
  if (res.error_code === 403) return true; // blocked, kicked, not a member
  if (res.error_code !== 400) return false;
  const d = String(res.description ?? "").toLowerCase();
  return d.includes("chat not found") || d.includes("group chat was deactivated") || d.includes("user is deactivated");
}

/** Keep a message under Telegram's length limit without cutting a tag in half. */
function clip(html: string): string {
  if (html.length <= MAX_MESSAGE_LENGTH) return html;
  let cut = html.slice(0, MAX_MESSAGE_LENGTH - 20);
  const open = cut.lastIndexOf("<");
  if (open > cut.lastIndexOf(">")) cut = cut.slice(0, open);
  // Drop any tag left open (b, i, code) so Telegram can still read the text.
  cut = cut.replace(/<(b|i|code|u|s)>(?![\s\S]*<\/\1>)/g, "");
  return `${cut}\n…`;
}
