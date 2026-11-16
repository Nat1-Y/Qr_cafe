import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { eq, inArray } from "drizzle-orm";
import { db } from "../../../db/drizzle";
import { platformSettings } from "../../../db/tables/platform-settings.table";
import { openSecret, sealSecret } from "../../../common/crypto/secret-box";
import { isProduction } from "../../../common/config/secrets";

// The online payment gateways guests pay through, set up by the platform
// admin from the dashboard (Platform › Online payments) instead of .env.
// Stored in platform_settings: key "payment_gateway:<id>", value
//   { enabled, fields: { <non-secret>: "…" }, secrets: "<sealed JSON>" }.
// Secret values are encrypted at rest and never leave the server again: the
// dashboard only learns whether one is saved and its last 4 characters.

export type GatewayId = "chapa" | "ethswitch";
export const GATEWAY_IDS: GatewayId[] = ["chapa", "ethswitch"];

export interface GatewayFieldDef {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  placeholder?: string;
  help?: string;
  /** Must be a web address (https, or http for a local test server). */
  url?: boolean;
}

export interface GatewayDef {
  id: GatewayId;
  name: string;
  description: string;
  fields: GatewayFieldDef[];
}

export const GATEWAY_DEFS: Record<GatewayId, GatewayDef> = {
  chapa: {
    id: "chapa",
    name: "Chapa",
    description: "Guests pay with telebirr, CBE Birr, M-Pesa, bank cards and more on Chapa's payment page.",
    fields: [
      {
        key: "secret_key",
        label: "Secret key",
        secret: true,
        required: true,
        placeholder: "CHASECK_TEST-… or CHASECK-…",
        help: "Chapa dashboard › Settings › API keys. A CHASECK_TEST key takes test payments only.",
      },
      {
        key: "webhook_secret",
        label: "Webhook secret hash",
        secret: true,
        required: false,
        help: "Optional. The secret hash set on Chapa's Webhooks page; notices from Chapa are checked against it.",
      },
    ],
  },
  ethswitch: {
    id: "ethswitch",
    name: "EthSwitch",
    description: "Guests pay by card or bank account on the EthSwitch payment gateway page.",
    fields: [
      {
        key: "api_url",
        label: "Gateway API address",
        secret: false,
        required: true,
        url: true,
        placeholder: "https://…/payment/rest",
        help: "Given by EthSwitch with your merchant account. The test and live addresses are different.",
      },
      { key: "username", label: "Merchant API username", secret: false, required: true },
      { key: "password", label: "Merchant API password", secret: true, required: true },
      {
        key: "callback_secret",
        label: "Callback checksum key",
        secret: true,
        required: false,
        help: "Optional. When EthSwitch signs its payment notices, paste the key here so they are checked.",
      },
    ],
  },
};

const GATEWAY_KEY = (id: GatewayId) => `payment_gateway:${id}`;
const PUBLIC_API_URL_KEY = "payment_public_api_url";
/** TESTING ONLY: guests may order now and pay at the counter. Off unless switched on. */
const COUNTER_KEY = "payment_counter";

interface StoredGateway {
  enabled?: boolean;
  fields?: Record<string, string>;
  secrets?: string | null;
}

/** A gateway's settings, decrypted, for the adapters. */
export interface GatewayConfig {
  id: GatewayId;
  enabled: boolean;
  fields: Record<string, string>;
  secrets: Record<string, string>;
  /** Saved secrets can't be read (the encryption key changed): enter them again. */
  unreadable: boolean;
  updatedAt: Date | null;
}

const CACHE_MS = 5_000;

function isGatewayId(id: string): id is GatewayId {
  return (GATEWAY_IDS as string[]).includes(id);
}

function last4(value: string): string {
  return value.length > 8 ? value.slice(-4) : "";
}

/** https anywhere; http only for a local test server, or outside production. */
export function checkGatewayUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BadRequestException("Enter a full web address, starting with https://");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && (local || !isProduction()))) {
    throw new BadRequestException("The address must start with https://");
  }
  return url.toString().replace(/\/+$/, "");
}

@Injectable()
export class GatewayConfigService {
  private readonly logger = new Logger(GatewayConfigService.name);
  private cache: { at: number; rows: Map<string, { value: unknown; updated_at: Date }> } | null = null;

  private async rows(): Promise<Map<string, { value: unknown; updated_at: Date }>> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.rows;
    const keys = [...GATEWAY_IDS.map(GATEWAY_KEY), PUBLIC_API_URL_KEY, COUNTER_KEY];
    const rows = await db
      .select({ key: platformSettings.key, value: platformSettings.value, updated_at: platformSettings.updated_at })
      .from(platformSettings)
      .where(inArray(platformSettings.key, keys));
    const map = new Map(rows.map((r) => [r.key, { value: r.value, updated_at: r.updated_at }]));
    this.cache = { at: Date.now(), rows: map };
    return map;
  }

  /** Forget the cached copy (after a change, and in tests). */
  invalidate(): void {
    this.cache = null;
  }

  async get(id: GatewayId): Promise<GatewayConfig> {
    const row = (await this.rows()).get(GATEWAY_KEY(id));
    const stored = (row?.value ?? {}) as StoredGateway;
    let secrets: Record<string, string> = {};
    let unreadable = false;
    if (stored.secrets) {
      try {
        secrets = openSecret<Record<string, string>>(stored.secrets) ?? {};
      } catch {
        unreadable = true;
        this.logger.warn(`Saved ${id} keys can't be read (the encryption key changed?). Enter them again.`);
      }
    }
    return {
      id,
      enabled: stored.enabled === true,
      fields: { ...(stored.fields ?? {}) },
      secrets,
      unreadable,
      updatedAt: row?.updated_at ?? null,
    };
  }

  /** Every required field is filled in (secrets readable). */
  isComplete(cfg: GatewayConfig): boolean {
    if (cfg.unreadable) return false;
    return GATEWAY_DEFS[cfg.id].fields
      .filter((f) => f.required)
      .every((f) => Boolean((f.secret ? cfg.secrets[f.key] : cfg.fields[f.key])?.trim()));
  }

  /** On and fully set up: guests can pay through it. */
  async ready(id: GatewayId): Promise<boolean> {
    const cfg = await this.get(id);
    return cfg.enabled && this.isComplete(cfg);
  }

  /** The API's public address (https://api.example.et/api), for gateway callbacks. */
  async publicApiUrl(): Promise<string | null> {
    const row = (await this.rows()).get(PUBLIC_API_URL_KEY);
    const url = (row?.value as { url?: unknown } | undefined)?.url;
    return typeof url === "string" && url ? url : null;
  }

  /**
   * TESTING ONLY — "Pay at the counter": guests may send their order without
   * paying first, and the cashier collects at the Till. Off unless the
   * platform admin switches it on.
   */
  async counterEnabled(): Promise<boolean> {
    const row = (await this.rows()).get(COUNTER_KEY);
    return (row?.value as { enabled?: unknown } | undefined)?.enabled === true;
  }

  async setCounterEnabled(raw: unknown, actorUserId: string | null): Promise<boolean> {
    if (typeof raw !== "boolean") throw new BadRequestException("Choose on or off.");
    await this.put(COUNTER_KEY, { enabled: raw }, actorUserId);
    return raw;
  }

  /** Where a gateway sends its payment notices, when the public address is set. */
  async noticeUrls(id: GatewayId): Promise<{ webhook: string; callback: string } | null> {
    const base = await this.publicApiUrl();
    if (!base) return null;
    return {
      webhook: `${base}/public/payments/${id}/webhook`,
      callback: `${base}/public/payments/${id}/callback`,
    };
  }

  /** For the platform admin's page: settings with every secret masked. */
  async describe() {
    const gateways = [];
    for (const id of GATEWAY_IDS) {
      const cfg = await this.get(id);
      const def = GATEWAY_DEFS[id];
      gateways.push({
        id,
        name: def.name,
        description: def.description,
        enabled: cfg.enabled,
        complete: this.isComplete(cfg),
        ready: cfg.enabled && this.isComplete(cfg),
        unreadable: cfg.unreadable,
        mode: id === "chapa" && cfg.secrets.secret_key ? (cfg.secrets.secret_key.startsWith("CHASECK_TEST") ? "test" : "live") : null,
        updated_at: cfg.updatedAt,
        notice_urls: await this.noticeUrls(id),
        fields: def.fields.map((f) => {
          const value = f.secret ? cfg.secrets[f.key] : cfg.fields[f.key];
          return {
            ...f,
            // Secrets are never sent back: only whether one is saved, and its end.
            value: f.secret ? null : (value ?? ""),
            saved: Boolean(value),
            hint: f.secret && value ? last4(value) : "",
          };
        }),
      });
    }
    return {
      public_api_url: await this.publicApiUrl(),
      // TESTING ONLY: guests may order and pay at the counter.
      counter: { enabled: await this.counterEnabled() },
      gateways,
    };
  }

  /**
   * Change one gateway. In `fields`: a string sets the value; "" (or null)
   * clears a plain field; a secret left out or sent as "" keeps the saved one,
   * and null removes it.
   */
  async update(
    rawId: string,
    input: { enabled?: unknown; fields?: unknown },
    actorUserId: string | null,
  ): Promise<GatewayConfig> {
    if (!isGatewayId(rawId)) throw new BadRequestException("Unknown payment gateway.");
    const id = rawId;
    const def = GATEWAY_DEFS[id];
    this.invalidate();
    const current = await this.get(id);
    const fields = { ...current.fields };
    // Unreadable secrets can't be kept; they must be entered again.
    const secrets = current.unreadable ? {} : { ...current.secrets };

    if (input.fields !== undefined) {
      if (!input.fields || typeof input.fields !== "object" || Array.isArray(input.fields)) {
        throw new BadRequestException("Send the settings as a list of fields.");
      }
      for (const [key, raw] of Object.entries(input.fields as Record<string, unknown>)) {
        const f = def.fields.find((x) => x.key === key);
        if (!f) throw new BadRequestException(`Unknown setting: ${key}`);
        if (raw !== null && typeof raw !== "string") throw new BadRequestException(`${f.label}: enter text.`);
        const value = typeof raw === "string" ? raw.trim() : null;
        if (value && value.length > 500) throw new BadRequestException(`${f.label} is too long.`);
        if (value && /\s/.test(value) && f.secret) throw new BadRequestException(`${f.label} can't contain spaces.`);
        if (f.secret) {
          if (value === null) delete secrets[key];
          else if (value) secrets[key] = value;
        } else if (!value) {
          delete fields[key];
        } else {
          fields[key] = f.url ? checkGatewayUrl(value) : value;
        }
      }
    }

    let enabled = current.enabled;
    if (input.enabled !== undefined) {
      if (typeof input.enabled !== "boolean") throw new BadRequestException("Choose on or off.");
      enabled = input.enabled;
    }
    const next: GatewayConfig = { ...current, enabled, fields, secrets, unreadable: false };
    if (enabled && !this.isComplete(next)) {
      const missing = def.fields
        .filter((f) => f.required && !(f.secret ? secrets[f.key] : fields[f.key]))
        .map((f) => f.label);
      throw new BadRequestException(`Fill in ${missing.join(", ")} before switching ${def.name} on.`);
    }

    const value: StoredGateway = {
      enabled,
      fields,
      secrets: Object.keys(secrets).length ? sealSecret(secrets) : null,
    };
    await this.put(GATEWAY_KEY(id), value, actorUserId);
    return this.get(id);
  }

  async setPublicApiUrl(raw: unknown, actorUserId: string | null): Promise<string | null> {
    if (raw !== null && typeof raw !== "string") throw new BadRequestException("Enter a web address.");
    const value = typeof raw === "string" ? raw.trim() : "";
    const url = value ? checkGatewayUrl(value) : null;
    await this.put(PUBLIC_API_URL_KEY, { url }, actorUserId);
    return url;
  }

  private async put(key: string, value: unknown, actorUserId: string | null) {
    const now = new Date();
    await db
      .insert(platformSettings)
      .values({ key, value: value as object, updated_by: actorUserId, updated_at: now })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: value as object, updated_by: actorUserId, updated_at: now },
      });
    this.invalidate();
  }

  /** Remove a gateway's settings entirely (tests). */
  async clear(id: GatewayId): Promise<void> {
    await db.delete(platformSettings).where(eq(platformSettings.key, GATEWAY_KEY(id)));
    this.invalidate();
  }
}
