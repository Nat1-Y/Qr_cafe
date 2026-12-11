import { Injectable, Logger } from "@nestjs/common";
import { TelegramApi, type ApiResult, type InlineButton, type TelegramMessage } from "./telegram-api";
import { TelegramConfigService } from "./telegram-config.service";
import { TelegramLinksService, type LinkRow, type Person } from "./telegram-links.service";
import type { AlertId } from "./telegram-alerts";
import type { Lang } from "./telegram-types";

export interface Built {
  html: string;
  buttons?: InlineButton[][];
  silent?: boolean;
}

/**
 * Sends to linked chats. Keeps the list of chats healthy: a chat that
 * blocked the bot or removed it from the group is switched off (the
 * dashboard shows why), and a group that became a supergroup keeps working
 * under its new id.
 */
@Injectable()
export class TelegramSender {
  private readonly logger = new Logger(TelegramSender.name);

  constructor(
    private readonly api: TelegramApi,
    private readonly config: TelegramConfigService,
    private readonly links: TelegramLinksService,
  ) {}

  /** The bot is set up and switched on. Loads the token into the API client. */
  async ready(): Promise<boolean> {
    const cfg = await this.config.get();
    const on = cfg.enabled && !!cfg.token;
    this.api.setToken(on ? cfg.token : null);
    return on;
  }

  /** Send to one chat, fixing up the link on the way. */
  async sendToChat(chatId: string, built: Built, linkId?: string): Promise<ApiResult<TelegramMessage>> {
    let res = await this.api.sendMessage(chatId, built.html, { buttons: built.buttons, silent: built.silent });
    if (!res.ok && res.migrateTo) {
      await this.links.migrateChat(chatId, res.migrateTo);
      res = await this.api.sendMessage(res.migrateTo, built.html, { buttons: built.buttons, silent: built.silent });
    }
    if (res.ok) {
      if (linkId) await this.links.touch(linkId).catch(() => undefined);
    } else if (res.chatGone) {
      this.logger.warn(`Telegram chat ${chatId} is gone (${res.description}); switching it off`);
      await this.links.markGone(
        chatId,
        res.error_code === 403
          ? "The bot was blocked, or removed from the group. Connect again to turn alerts back on."
          : "Telegram can't find this chat any more. Connect again to turn alerts back on.",
      );
    } else {
      this.logger.warn(`Telegram send to ${chatId} failed: ${res.description}`);
    }
    return res;
  }

  /** Would anyone at this branch get this alert? (Skip heavy work when not.) */
  async wants(alert: AlertId, businessId: string, branchId: string): Promise<boolean> {
    if (!(await this.links.businessHasLinks(businessId))) return false;
    return (await this.links.recipients(businessId, branchId, alert)).length > 0;
  }

  /**
   * One alert, to everyone at this branch who should get it, each in their
   * own language. `key` (optional) makes it go out once only.
   */
  async broadcast(
    alert: AlertId,
    scope: { businessId: string; branchId: string; happenedAt?: Date; key?: string },
    build: (lang: Lang, link: LinkRow, person: Person | null) => Built | null,
  ): Promise<number> {
    if (!(await this.ready())) return 0;
    if (!(await this.links.businessHasLinks(scope.businessId))) return 0;
    const recipients = await this.links.recipients(scope.businessId, scope.branchId, alert, scope.happenedAt);
    if (!recipients.length) return 0;
    if (scope.key && !(await this.links.claim(scope.key, scope.businessId, scope.branchId))) return 0;
    // Chats don't wait for each other (the API client keeps Telegram's limits).
    const results = await Promise.all(
      recipients.map(async (r) => {
        const built = build(r.lang, r.link, r.person);
        if (!built) return false;
        return (await this.sendToChat(r.link.chat_id, built, r.link.id)).ok;
      }),
    );
    return results.filter(Boolean).length;
  }

  /**
   * One alert to one person's own chats only (about something of theirs).
   * `key` (optional) makes it go out once only.
   */
  async sendToUser(
    alert: AlertId,
    scope: { businessId: string; branchId: string | null; userId: string; key?: string },
    build: (lang: Lang) => Built | null,
  ): Promise<number> {
    if (!(await this.ready())) return 0;
    if (!(await this.links.businessHasLinks(scope.businessId))) return 0;
    const recipients = await this.links.personRecipients(scope.businessId, scope.branchId, scope.userId, alert);
    if (!recipients.length) return 0;
    if (scope.key && !(await this.links.claim(scope.key, scope.businessId, scope.branchId))) return 0;
    let sent = 0;
    for (const r of recipients) {
      const built = build(r.lang);
      if (built && (await this.sendToChat(r.link.chat_id, built, r.link.id)).ok) sent++;
    }
    return sent;
  }
}
