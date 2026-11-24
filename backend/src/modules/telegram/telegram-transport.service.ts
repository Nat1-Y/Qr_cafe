import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { GatewayConfigService } from "../payment/providers/gateway-config.service";
import { TelegramApi, type TelegramUpdate } from "./telegram-api";
import { TelegramConfigService } from "./telegram-config.service";
import { TelegramBotService } from "./telegram-bot.service";

const ALLOWED_UPDATES = ["message", "callback_query", "my_chat_member"];
const RECHECK_MS = 10 * 60_000;
const POLL_SECONDS = 25;

export const WEBHOOK_PATH = "/public/telegram/webhook";

/** The commands people see in the bot's menu, in both languages. */
const COMMANDS = {
  en: [
    ["today", "Sales so far today"],
    ["yesterday", "Yesterday's sales"],
    ["week", "This week"],
    ["month", "This month"],
    ["branches", "Today, branch by branch"],
    ["stock", "Items that are low"],
    ["open", "Orders not paid yet"],
    ["language", "English or Amharic"],
    ["help", "What you can ask"],
    ["stop", "Stop getting alerts"],
  ],
  am: [
    ["today", "የዛሬ ሽያጭ"],
    ["yesterday", "የትናንት ሽያጭ"],
    ["week", "የዚህ ሳምንት"],
    ["month", "የዚህ ወር"],
    ["branches", "ዛሬ በየቅርንጫፉ"],
    ["stock", "ዝቅ ያሉ እቃዎች"],
    ["open", "ያልተከፈሉ ትዕዛዞች"],
    ["language", "English ወይም አማርኛ"],
    ["help", "መጠየቅ የሚችሉት"],
    ["stop", "ማሳወቂያ አቁም"],
  ],
};

/**
 * How Telegram reaches us. With a public https address (Platform › Online
 * payments › "Payment notices address") Telegram calls our webhook; without
 * one — a café running the system on its own Wi-Fi — we ask Telegram for new
 * messages every few seconds (long polling). Switches by itself when the
 * address or the token changes. TELEGRAM_MODE=polling|webhook forces one.
 */
@Injectable()
export class TelegramTransport implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TelegramTransport.name);
  private signature: string | null = null;
  private polling = false;
  private pollAbort: AbortController | null = null;
  private recheck: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(
    private readonly api: TelegramApi,
    private readonly config: TelegramConfigService,
    private readonly gateways: GatewayConfigService,
    private readonly bot: TelegramBotService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.JEST_WORKER_ID) return; // tests drive the bot directly
    void this.apply();
    this.recheck = setInterval(() => void this.apply(), RECHECK_MS);
    this.recheck.unref?.();
  }

  onModuleDestroy() {
    this.stopped = true;
    if (this.recheck) clearInterval(this.recheck);
    this.stopPolling();
  }

  /** The address Telegram calls, or null when there is no public https address. */
  async webhookUrl(): Promise<string | null> {
    const base = await this.gateways.publicApiUrl();
    if (!base || !base.startsWith("https://")) return null;
    return `${base.replace(/\/+$/, "")}${WEBHOOK_PATH}`;
  }

  /** Connect (again) using the saved settings. Safe to call any time. */
  async apply(force = false): Promise<void> {
    try {
      const cfg = await this.config.get();
      const on = cfg.enabled && !!cfg.token;
      const url = on ? await this.webhookUrl() : null;
      const forced = process.env.TELEGRAM_MODE;
      const mode: "webhook" | "polling" = forced === "polling" ? "polling" : forced === "webhook" && url ? "webhook" : url ? "webhook" : "polling";
      const signature = on ? `${cfg.token}|${mode}|${url ?? ""}` : "off";
      if (!force && signature === this.signature) return;
      this.signature = signature;
      this.stopPolling();
      this.api.setToken(on ? cfg.token : null);
      if (!on) return;

      const me = await this.api.call<{ id: number; username: string; first_name: string }>("getMe");
      if (!me.ok || !me.result) {
        await this.config.recordStatus({ last_error: `Telegram did not accept the token: ${me.description ?? "no answer"}` });
        this.signature = null; // try again on the next check
        return;
      }
      const botInfo = { id: me.result.id, username: me.result.username, name: me.result.first_name };
      await this.setCommands();

      if (mode === "webhook" && url) {
        const secret = await this.config.ensureWebhookSecret();
        const res = await this.api.call("setWebhook", { url, secret_token: secret, allowed_updates: ALLOWED_UPDATES, max_connections: 20 });
        if (!res.ok) {
          await this.config.recordStatus({ bot: botInfo, mode: "polling", webhook_url: null, last_error: `Telegram refused the webhook address: ${res.description}` });
          await this.startPolling();
          return;
        }
        await this.config.recordStatus({ bot: botInfo, mode: "webhook", webhook_url: url, last_error: null });
        this.logger.log(`Telegram bot @${botInfo.username} is using the webhook ${url}`);
        return;
      }
      // Polling and a webhook can't both be on.
      await this.api.call("deleteWebhook", { drop_pending_updates: false });
      await this.config.recordStatus({ bot: botInfo, mode: "polling", webhook_url: null, last_error: null });
      await this.startPolling();
      this.logger.log(`Telegram bot @${botInfo.username} is asking Telegram for new messages (no public address)`);
    } catch (err) {
      this.signature = null;
      this.logger.warn(`Telegram connect failed: ${(err as Error)?.message}`);
    }
  }

  private async setCommands() {
    const toList = (rows: string[][]) => rows.map(([command, description]) => ({ command, description }));
    await this.api.call("setMyCommands", { commands: toList(COMMANDS.en), scope: { type: "all_private_chats" } });
    await this.api.call("setMyCommands", { commands: toList(COMMANDS.am), scope: { type: "all_private_chats" }, language_code: "am" });
  }

  private async startPolling() {
    if (this.polling || this.stopped) return;
    this.polling = true;
    let offset = 0;
    const loop = async () => {
      while (this.polling && !this.stopped) {
        this.pollAbort = new AbortController();
        const res = await this.api.call<TelegramUpdate[]>(
          "getUpdates",
          { offset, timeout: POLL_SECONDS, allowed_updates: ALLOWED_UPDATES },
          { timeoutMs: (POLL_SECONDS + 10) * 1000, signal: this.pollAbort.signal },
        );
        if (!this.polling) break;
        if (!res.ok) {
          // 409: a webhook is set elsewhere, or another server polls the same bot.
          if (res.error_code === 409) this.logger.warn("Another server is reading this bot's messages. Use one server per bot.");
          await new Promise((r) => setTimeout(r, 5_000));
          continue;
        }
        for (const update of res.result ?? []) {
          offset = Math.max(offset, update.update_id + 1);
          await this.bot.handleUpdate(update);
        }
      }
    };
    void loop().finally(() => {
      this.polling = false;
    });
  }

  private stopPolling() {
    this.polling = false;
    this.pollAbort?.abort();
    this.pollAbort = null;
  }
}
