import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import webpush from "web-push";
import { db } from "../../db/drizzle";
import { platformSettings } from "../../db/tables/platform-settings.table";
import { users } from "../../db/tables/users.table";
import { webPushDevices } from "../../db/tables/web-push.table";
import { openSecret, sealSecret } from "../../common/crypto/secret-box";
import { createI18n } from "../../common/i18n/engine";
import { alerts } from "../../common/i18n/alerts-am";

/** One alert for a phone. Title and body in English; translated per phone. */
export interface PhoneAlert {
  kind: string;
  title: string;
  body?: string | null;
  /** A dashboard path. Cashiers and waiters always open their own home. */
  link?: string | null;
  /** A newer alert with the same tag replaces the older one on the phone. */
  tag: string;
  /** How long a phone with no internet can still get it. Default: 3 days. */
  keepMinutes?: number;
}

type Device = typeof webPushDevices.$inferSelect;
type Keys = { publicKey: string; privateKey: string };

const SETTING = "web_push_keys";
const MAX_DEVICES = 10;
const SEND_TIMEOUT_MS = 10_000;

// A phone with no internet gets the alert when it is back online, if that is
// within this time (see PhoneAlert.keepMinutes).
const KEEP_MINUTES = 3 * 24 * 60;

// The server posts to the address a browser sends us, so only the phone
// makers' own push services are allowed (never a private or made-up address).
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^jmt17\.google\.com$/,
  /^(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^(?:[a-z0-9-]+\.)*push\.apple\.com$/,
  /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/,
];

export function isPushAddress(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1000) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

/** The base64url text holds exactly this many bytes. */
function hasBytes(value: unknown, bytes: number): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]+=*$/.test(value) && Buffer.from(value, "base64url").length === bytes;
}

const APPS = ["dashboard", "cashier", "waiter", "kitchen"];

const amharic = createI18n([alerts]);
amharic.setLang("am");

/** What the phone's service worker (web/public/sw.js) gets. */
export function phonePayload(device: Pick<Device, "language" | "app">, a: PhoneAlert) {
  const say = (s: string) => (device.language === "en" ? s : amharic.tr(s));
  return {
    kind: a.kind,
    title: say(a.title),
    body: a.body ? say(a.body).slice(0, 500) : "",
    url: device.app === "dashboard" ? a.link || "/dashboard" : `/${device.app}`,
    tag: a.tag,
  };
}

/**
 * Alerts on phones while the web app is closed. Browsers hand us an address
 * at their maker's push service; we post an encrypted message there and the
 * phone shows it. The server makes its own key pair the first time, so there
 * is nothing to set up.
 */
@Injectable()
export class WebPushService {
  private readonly logger = new Logger(WebPushService.name);
  private keys: Promise<Keys> | null = null;
  private readonly pending = new Set<Promise<unknown>>();

  async publicKey(): Promise<string> {
    return (await this.loadKeys()).publicKey;
  }

  /**
   * Turn on alerts for one browser. It now belongs to this person only, unless
   * it is a tablet that keeps several people (`shared`): then the others of
   * the same business keep getting their alerts there too.
   */
  async save(userId: string, raw: unknown): Promise<void> {
    const body = (raw ?? {}) as {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
      language?: unknown;
      app?: unknown;
      shared?: unknown;
    };
    const p256dh = body.keys?.p256dh;
    const auth = body.keys?.auth;
    if (!isPushAddress(body.endpoint) || !hasBytes(p256dh, 65) || !hasBytes(auth, 16)) {
      throw new BadRequestException("This phone can't get alerts.");
    }
    const row = {
      user_id: userId,
      p256dh,
      auth,
      language: body.language === "en" ? "en" : "am",
      app: APPS.includes(String(body.app)) ? String(body.app) : "dashboard",
      updated_at: new Date(),
    };
    const endpoint = body.endpoint;
    await db.transaction(async (tx) => {
      const others = await tx
        .select({ id: webPushDevices.id, business: users.business_id })
        .from(webPushDevices)
        .innerJoin(users, eq(users.id, webPushDevices.user_id))
        .where(and(eq(webPushDevices.endpoint, endpoint), ne(webPushDevices.user_id, userId)));
      if (others.length) {
        const [me] = await tx.select({ business: users.business_id }).from(users).where(eq(users.id, userId)).limit(1);
        // Never someone of another business, and on a phone that isn't shared
        // nobody before this person.
        const gone = others
          .filter((o) => body.shared !== true || !me?.business || o.business !== me.business)
          .map((o) => o.id);
        if (gone.length) await tx.delete(webPushDevices).where(inArray(webPushDevices.id, gone));
      }
      await tx
        .insert(webPushDevices)
        .values({ ...row, endpoint })
        .onConflictDoUpdate({ target: [webPushDevices.endpoint, webPushDevices.user_id], set: row });
    });
    // Old browsers pile up over the years: keep the newest few.
    const mine = await db
      .select({ id: webPushDevices.id })
      .from(webPushDevices)
      .where(eq(webPushDevices.user_id, userId))
      .orderBy(desc(webPushDevices.updated_at));
    const old = mine.slice(MAX_DEVICES).map((d) => d.id);
    if (old.length) await db.delete(webPushDevices).where(inArray(webPushDevices.id, old));
  }

  async remove(userId: string, endpoint: unknown): Promise<void> {
    if (typeof endpoint !== "string") return;
    await db.delete(webPushDevices).where(and(eq(webPushDevices.user_id, userId), eq(webPushDevices.endpoint, endpoint)));
  }

  /** A test message to the browser that asked for it. */
  async test(userId: string, endpoint: unknown): Promise<void> {
    const [device] =
      typeof endpoint === "string"
        ? await db
            .select()
            .from(webPushDevices)
            .where(and(eq(webPushDevices.user_id, userId), eq(webPushDevices.endpoint, endpoint)))
            .limit(1)
        : [];
    const ok =
      !!device &&
      (await this.deliver(device, {
        kind: "test",
        title: "Phone alerts work",
        body: "You will get alerts here, even when the app is closed.",
        tag: "test",
        keepMinutes: 10,
      }));
    if (!ok) throw new BadRequestException("We couldn't send the test. Please try again.");
  }

  /** Send to every phone of these people. In the background: nobody waits for it. */
  send(userIds: string[], alert: PhoneAlert): void {
    if (!userIds.length) return;
    this.run(async () => {
      const rows = await db
        .select({ device: webPushDevices, active: users.is_active })
        .from(webPushDevices)
        .innerJoin(users, eq(users.id, webPushDevices.user_id))
        .where(inArray(webPushDevices.user_id, [...new Set(userIds)]));
      // Someone switched off by the owner gets nothing more.
      await Promise.all(rows.filter((r) => r.active !== false).map((r) => this.deliver(r.device, alert)));
    });
  }

  /** Run something in the background; a problem is logged, never thrown. */
  run(fn: () => Promise<unknown>): void {
    const p: Promise<unknown> = fn()
      .catch((err) => this.logger.warn(`Phone alert failed: ${(err as Error)?.message}`))
      .finally(() => this.pending.delete(p));
    this.pending.add(p);
  }

  /** Wait for everything started so far (tests). */
  async settle() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  private async deliver(device: Device, alert: PhoneAlert): Promise<boolean> {
    try {
      const keys = await this.loadKeys();
      await webpush.sendNotification(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
        JSON.stringify(phonePayload(device, alert)),
        {
          // Push services want a contact for the sender. WEB_PUSH_CONTACT can
          // be a real "mailto:" or https address; nothing private by default.
          vapidDetails: { subject: process.env.WEB_PUSH_CONTACT?.trim() || "mailto:push@example.com", ...keys },
          TTL: (alert.keepMinutes ?? KEEP_MINUTES) * 60,
          urgency: "high",
          timeout: SEND_TIMEOUT_MS,
        },
      );
      return true;
    } catch (err) {
      const status = (err as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) {
        // Turned off on the phone, or the browser is gone.
        await db.delete(webPushDevices).where(eq(webPushDevices.id, device.id));
      } else {
        // Never log the address itself: whoever has it could bother the phone.
        this.logger.warn(`Phone alert to ${new URL(device.endpoint).hostname} failed: ${status ?? (err as Error)?.message}`);
      }
      return false;
    }
  }

  private loadKeys(): Promise<Keys> {
    this.keys ??= this.readOrMakeKeys().catch((err) => {
      this.keys = null; // try again next time
      throw err;
    });
    return this.keys;
  }

  private async readOrMakeKeys(): Promise<Keys> {
    const read = async () => {
      const [row] = await db.select().from(platformSettings).where(eq(platformSettings.key, SETTING)).limit(1);
      return (row?.value as { secrets?: string } | undefined)?.secrets;
    };
    const saved = await read();
    if (saved) {
      try {
        return openSecret<Keys>(saved);
      } catch {
        // JWT_SECRET changed. New keys; every phone signs up again by itself
        // the next time the web app is opened there.
        this.logger.warn("The saved phone alert keys can't be read. Making new ones.");
        await db.delete(webPushDevices);
        await db.delete(platformSettings).where(eq(platformSettings.key, SETTING));
      }
    }
    await db
      .insert(platformSettings)
      .values({ key: SETTING, value: { secrets: sealSecret(webpush.generateVAPIDKeys()) } })
      .onConflictDoNothing();
    return openSecret<Keys>((await read()) as string);
  }
}
