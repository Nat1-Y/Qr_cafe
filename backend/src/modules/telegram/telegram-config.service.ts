import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { randomBytes } from "crypto";
import { eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { platformSettings } from "../../db/tables/platform-settings.table";
import { openSecret, sealSecret } from "../../common/crypto/secret-box";

// The platform's one Telegram bot (owned by NYT, used by every business).
// The platform admin pastes the bot token from @BotFather on the dashboard;
// it is stored encrypted in platform_settings, never sent back. For servers
// set up by hand, TELEGRAM_BOT_TOKEN works too (the dashboard's token wins).

const KEY = "telegram_bot";
const TOKEN_SHAPE = /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/;

interface Stored {
  enabled?: boolean;
  /** sealSecret({ token, webhookSecret }) */
  secrets?: string | null;
  bot?: { id: number; username: string; name: string } | null;
  mode?: "webhook" | "polling" | null;
  webhook_url?: string | null;
  last_error?: string | null;
  checked_at?: string | null;
}

export interface BotConfig {
  enabled: boolean;
  token: string | null;
  /** Telegram sends this back on every webhook call; we check it. */
  webhookSecret: string | null;
  tokenSource: "dashboard" | "env" | null;
  unreadable: boolean;
  bot: { id: number; username: string; name: string } | null;
  mode: "webhook" | "polling" | null;
  webhookUrl: string | null;
  lastError: string | null;
  checkedAt: string | null;
  updatedAt: Date | null;
}

function last4(v: string) {
  return v.length > 8 ? v.slice(-4) : "";
}

@Injectable()
export class TelegramConfigService {
  private readonly logger = new Logger(TelegramConfigService.name);
  private cache: { at: number; cfg: BotConfig } | null = null;

  async get(): Promise<BotConfig> {
    if (this.cache && Date.now() - this.cache.at < 5_000) return this.cache.cfg;
    const [row] = await db.select().from(platformSettings).where(eq(platformSettings.key, KEY)).limit(1);
    const stored = (row?.value ?? {}) as Stored;
    let token: string | null = null;
    let webhookSecret: string | null = null;
    let unreadable = false;
    if (stored.secrets) {
      try {
        const s = openSecret<{ token?: string; webhookSecret?: string }>(stored.secrets);
        token = s.token || null;
        webhookSecret = s.webhookSecret || null;
      } catch {
        unreadable = true;
      }
    }
    let tokenSource: BotConfig["tokenSource"] = token ? "dashboard" : null;
    const envToken = String(process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
    if (!token && envToken) {
      token = envToken;
      tokenSource = "env";
    }
    const cfg: BotConfig = {
      // A token from the server settings is on unless the admin switched it off.
      enabled: stored.enabled ?? tokenSource === "env",
      token,
      webhookSecret,
      tokenSource,
      unreadable,
      bot: stored.bot ?? null,
      mode: stored.mode ?? null,
      webhookUrl: stored.webhook_url ?? null,
      lastError: stored.last_error ?? null,
      checkedAt: stored.checked_at ?? null,
      updatedAt: row?.updated_at ?? null,
    };
    this.cache = { at: Date.now(), cfg };
    return cfg;
  }

  invalidate() {
    this.cache = null;
  }

  /** Ready to send: switched on and has a token. */
  async ready(): Promise<boolean> {
    const cfg = await this.get();
    return cfg.enabled && !!cfg.token;
  }

  /** Save a new token and/or switch on/off. A new token gets a new webhook secret. */
  async update(input: { token?: unknown; enabled?: unknown }, actorUserId: string | null): Promise<void> {
    const [row] = await db.select().from(platformSettings).where(eq(platformSettings.key, KEY)).limit(1);
    const stored = { ...((row?.value ?? {}) as Stored) };
    if (input.token !== undefined) {
      const token = String(input.token ?? "").trim();
      if (!token) {
        stored.secrets = null;
        stored.bot = null;
      } else {
        if (!TOKEN_SHAPE.test(token)) {
          throw new BadRequestException(
            "That doesn't look like a bot token. It looks like 123456789:AAH... — copy it again from @BotFather.",
          );
        }
        stored.secrets = sealSecret({ token, webhookSecret: randomBytes(24).toString("hex") });
        stored.bot = null;
        stored.last_error = null;
      }
    }
    if (input.enabled !== undefined) {
      if (typeof input.enabled !== "boolean") throw new BadRequestException("Choose on or off.");
      stored.enabled = input.enabled;
    }
    await this.write(stored, actorUserId);
  }

  /** The env token has no stored webhook secret: make one and keep it. */
  async ensureWebhookSecret(): Promise<string> {
    const cfg = await this.get();
    if (cfg.webhookSecret) return cfg.webhookSecret;
    const secret = randomBytes(24).toString("hex");
    const [row] = await db.select().from(platformSettings).where(eq(platformSettings.key, KEY)).limit(1);
    const stored = { ...((row?.value ?? {}) as Stored) };
    // Keep a dashboard token if there is one; otherwise only the secret.
    stored.secrets = sealSecret({ token: cfg.tokenSource === "dashboard" ? cfg.token : undefined, webhookSecret: secret });
    await this.write(stored, null);
    return secret;
  }

  /** What the transport found when it last connected (shown to the admin). */
  async recordStatus(status: {
    bot?: Stored["bot"];
    mode?: Stored["mode"];
    webhook_url?: string | null;
    last_error?: string | null;
  }) {
    const [row] = await db.select().from(platformSettings).where(eq(platformSettings.key, KEY)).limit(1);
    const stored = { ...((row?.value ?? {}) as Stored), ...status, checked_at: new Date().toISOString() };
    await this.write(stored, row?.updated_by ?? null);
  }

  /** For the platform admin's page: no secrets. */
  async describe(publicApiUrl: string | null) {
    const cfg = await this.get();
    return {
      enabled: cfg.enabled,
      token_saved: !!cfg.token,
      token_hint: cfg.token ? last4(cfg.token) : "",
      token_source: cfg.tokenSource,
      unreadable: cfg.unreadable,
      bot: cfg.bot,
      mode: cfg.mode,
      webhook_url: cfg.webhookUrl,
      last_error: cfg.lastError,
      checked_at: cfg.checkedAt,
      public_api_url: publicApiUrl,
      updated_at: cfg.updatedAt,
    };
  }

  private async write(value: Stored, actorUserId: string | null) {
    const now = new Date();
    await db
      .insert(platformSettings)
      .values({ key: KEY, value: value as object, updated_by: actorUserId, updated_at: now })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: value as object, updated_by: actorUserId, updated_at: now },
      });
    this.invalidate();
  }
}
