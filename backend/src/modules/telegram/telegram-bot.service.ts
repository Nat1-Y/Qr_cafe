import { Injectable, Logger } from "@nestjs/common";
import { runWithTenant } from "../../common/tenant/tenant-context";
import { AssistService } from "../order/assist.service";
import { DataCleanupService } from "../data-cleanup/data-cleanup.service";
import { TelegramApi, type InlineButton, type TelegramCallbackQuery, type TelegramMessage, type TelegramUpdate } from "./telegram-api";
import { TelegramConfigService } from "./telegram-config.service";
import { TelegramLinksService, type LinkRow, type Person } from "./telegram-links.service";
import { TelegramReportsService, type BranchInfo } from "./telegram-reports.service";
import { TelegramSender } from "./telegram-sender.service";
import { kitchenSections } from "./telegram-alerts";
import { dayLabel, periodRange, rangeLabel, type PeriodKind } from "./telegram-time";
import {
  approvalDoneText,
  assistTakenText,
  bot,
  branchesText,
  esc,
  lowStockText,
  openOrdersText,
  salesText,
} from "./telegram-text";
import { asLang, type Lang } from "./telegram-types";

const PERIODS: Record<string, PeriodKind> = { today: "today", yesterday: "yesterday", week: "week", month: "month" };
// An owner with many branches gets one message per branch, up to this many.
const MAX_BRANCH_MESSAGES = 10;

/**
 * Everything people send to the bot: /start CODE (connect), the owner's
 * questions (/today, /stock…), and the buttons under alerts ("I'm going",
 * Approve / Reject, language).
 */
@Injectable()
export class TelegramBotService {
  private readonly logger = new Logger(TelegramBotService.name);

  constructor(
    private readonly api: TelegramApi,
    private readonly config: TelegramConfigService,
    private readonly sender: TelegramSender,
    private readonly links: TelegramLinksService,
    private readonly reports: TelegramReportsService,
    private readonly assist: AssistService,
    private readonly cleanup: DataCleanupService,
  ) {}

  /** One update from Telegram (webhook or polling). Never throws. */
  async handleUpdate(update: TelegramUpdate): Promise<void> {
    try {
      if (!(await this.sender.ready())) return;
      if (update.message) await this.onMessage(update.message);
      else if (update.callback_query) await this.onButton(update.callback_query);
      else if (update.my_chat_member) await this.onMembership(update.my_chat_member);
    } catch (err) {
      this.logger.warn(`Telegram update ${update?.update_id} failed: ${(err as Error)?.message}`);
    }
  }

  // ── messages ─────────────────────────────────────────────────────────────

  private async onMessage(msg: TelegramMessage) {
    const chatId = String(msg.chat.id);
    if (msg.migrate_to_chat_id) {
      await this.links.migrateChat(chatId, String(msg.migrate_to_chat_id));
      return;
    }
    if (msg.from?.is_bot) return;
    const text = (msg.text ?? "").trim();
    const isPrivate = msg.chat.type === "private";
    const cmd = await this.parseCommand(text);

    const chatLinks = await this.links.forChat(chatId);
    const lang = this.langFor(chatLinks, msg.from?.language_code);
    const t = bot(lang);
    const reply = (html: string, buttons?: InlineButton[][]) =>
      this.sender.sendToChat(chatId, { html, buttons });

    if (!cmd) {
      // Groups talk among themselves; only answer people in a private chat.
      if (isPrivate) await reply(chatLinks.length ? t.helpPerson : t.hello);
      return;
    }
    if (cmd.addressedElsewhere) return;

    switch (cmd.name) {
      case "start":
        if (cmd.arg) return this.connect(msg, cmd.arg);
        return reply(isPrivate ? (chatLinks.length ? t.helpPerson : t.hello) : t.helpGroup);
      case "help":
        return reply(isPrivate ? (chatLinks.length ? t.helpPerson : t.hello) : t.helpGroup);
      case "stop":
        return this.stop(msg, chatLinks, lang);
      case "language":
      case "lang":
        if (!chatLinks.length) return reply(t.notLinkedHere);
        return reply(t.chooseLanguage, [
          [
            { text: "English", callback_data: "lang:en" },
            { text: "አማርኛ", callback_data: "lang:am" },
          ],
        ]);
    }

    // The questions below are for people, in their own chat.
    if (!isPrivate) return reply(t.helpGroup);
    const link = chatLinks.find((l) => l.kind === "person");
    const person = link?.user_id ? await this.links.person(link.user_id) : null;
    if (!link || !person || !person.isActive) return reply(t.notLinkedHere);

    if (PERIODS[cmd.name]) return this.sales(chatId, link, person, lang, PERIODS[cmd.name]);
    if (cmd.name === "branches") return this.branchesToday(chatId, link, person, lang);
    if (cmd.name === "stock") return this.stock(chatId, link, person, lang);
    if (cmd.name === "open") return this.open(chatId, link, person, lang);
    return reply(t.unknown);
  }

  /** "/today@QrCafeBot" → today. A command for another bot in a group is skipped. */
  private async parseCommand(text: string): Promise<{ name: string; arg: string; addressedElsewhere: boolean } | null> {
    const m = /^\/([A-Za-z_]+)(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) return null;
    const target = m[2]?.toLowerCase();
    let elsewhere = false;
    if (target) {
      const me = (await this.config.get()).bot?.username?.toLowerCase();
      elsewhere = !!me && target !== me;
    }
    return { name: m[1].toLowerCase(), arg: (m[3] ?? "").trim(), addressedElsewhere: elsewhere };
  }

  // A chat with no link yet gets Amharic, like the rest of the system. (Telegram
  // has no Amharic of its own, so its language setting is almost always English.)
  private langFor(chatLinks: LinkRow[], _telegramLang?: string): Lang {
    if (chatLinks[0]) return asLang(chatLinks[0].language);
    return "am";
  }

  private async connect(msg: TelegramMessage, code: string) {
    const chatId = String(msg.chat.id);
    const res = await this.links.redeem(code, msg.chat, msg.from);
    const fallbackLang: Lang = "am";
    if (!res.ok) {
      const t = bot(fallbackLang);
      const html = res.reason === "needs_private" ? t.codeNeedsPrivate : res.reason === "needs_group" ? t.codeNeedsGroup : t.codeBad;
      await this.sender.sendToChat(chatId, { html });
      return;
    }
    const link = res.link;
    const t = bot(asLang(link.language));
    if (link.kind === "person") {
      const branch = link.branch_id ? await this.reports.branch(link.branch_id) : null;
      const biz = branch?.businessName ?? (await this.reports.businessBranches(link.business_id))[0]?.businessName ?? "";
      await this.sender.sendToChat(chatId, { html: t.connectedPerson(biz, branch ? branch.name : t.everyBranch) }, link.id);
      return;
    }
    const branch = link.branch_id ? await this.reports.branch(link.branch_id) : null;
    const branchName = branch?.name ?? "";
    if (link.kind === "staff_group") {
      await this.sender.sendToChat(chatId, { html: t.connectedStaff(branchName) }, link.id);
    } else {
      const sections = kitchenSections(link.alerts as Record<string, unknown>);
      await this.sender.sendToChat(
        chatId,
        { html: t.connectedKitchen(branchName, sections.length ? sections.join(", ") : t.allSections) },
        link.id,
      );
    }
  }

  private async stop(msg: TelegramMessage, chatLinks: LinkRow[], lang: Lang) {
    const chatId = String(msg.chat.id);
    const t = bot(lang);
    if (!chatLinks.length) {
      await this.sender.sendToChat(chatId, { html: t.notLinkedHere });
      return;
    }
    if (msg.chat.type !== "private") {
      const member = await this.api.call<{ status: string }>("getChatMember", { chat_id: chatId, user_id: msg.from?.id });
      const status = member.result?.status;
      if (status !== "creator" && status !== "administrator") {
        await this.sender.sendToChat(chatId, { html: t.onlyAdmins });
        return;
      }
    }
    for (const l of chatLinks) await this.links.update(l.id, { is_active: false, last_error: "Stopped from Telegram (/stop)." });
    await this.sender.sendToChat(chatId, { html: msg.chat.type === "private" ? t.stopped : t.stoppedGroup });
  }

  // ── questions ────────────────────────────────────────────────────────────

  /** The branches this person's link covers (owner: every branch). */
  private async branchesFor(link: LinkRow): Promise<BranchInfo[]> {
    if (link.branch_id) {
      const b = await this.reports.branch(link.branch_id);
      return b ? [b] : [];
    }
    return this.reports.businessBranches(link.business_id);
  }

  private async allowedBranches(link: LinkRow, person: Person, resource: string): Promise<BranchInfo[] | null> {
    const branches = await this.branchesFor(link);
    const out: BranchInfo[] = [];
    for (const b of branches) if (await this.links.personCanRead(person, resource, link.business_id, b.id)) out.push(b);
    return out.length ? out : branches.length ? null : [];
  }

  private async sales(chatId: string, link: LinkRow, person: Person, lang: Lang, kind: PeriodKind) {
    const t = bot(lang);
    const branches = await this.allowedBranches(link, person, "reports");
    if (branches === null) return void (await this.sender.sendToChat(chatId, { html: t.noReports }));
    if (!branches.length) return void (await this.sender.sendToChat(chatId, { html: t.noBranch }));
    const title = { today: t.today, yesterday: t.yesterday, week: t.thisWeek, month: t.thisMonth }[kind];
    for (const b of branches.slice(0, MAX_BRANCH_MESSAGES)) {
      const r = periodRange(kind, b.timeZone);
      const data = await this.reports.sales(b, r.from, r.to);
      const when = r.fromDate === r.toDate ? dayLabel(lang, r.fromDate, b.timeZone) : rangeLabel(lang, r.fromDate, r.toDate, b.timeZone);
      await this.sender.sendToChat(chatId, { html: salesText(lang, { title, when }, data) }, link.id);
    }
  }

  private async branchesToday(chatId: string, link: LinkRow, person: Person, lang: Lang) {
    const t = bot(lang);
    const branches = await this.allowedBranches(link, person, "reports");
    if (branches === null) return void (await this.sender.sendToChat(chatId, { html: t.noReports }));
    if (!branches.length) return void (await this.sender.sendToChat(chatId, { html: t.noBranch }));
    const rows = [];
    for (const b of branches) {
      const r = periodRange("today", b.timeZone);
      rows.push({ name: b.name, ...(await this.reports.totals(b.id, r.from, r.to)) });
    }
    const tz = branches[0].timeZone;
    await this.sender.sendToChat(
      chatId,
      { html: branchesText(lang, dayLabel(lang, periodRange("today", tz).fromDate, tz), rows) },
      link.id,
    );
  }

  private async stock(chatId: string, link: LinkRow, person: Person, lang: Lang) {
    const t = bot(lang);
    const branches = await this.allowedBranches(link, person, "inventory");
    if (branches === null) return void (await this.sender.sendToChat(chatId, { html: t.noStock }));
    if (!branches.length) return void (await this.sender.sendToChat(chatId, { html: t.noBranch }));
    for (const b of branches.slice(0, MAX_BRANCH_MESSAGES)) {
      await this.sender.sendToChat(chatId, { html: lowStockText(lang, b.name, await this.reports.lowStock(b.id), true) }, link.id);
    }
  }

  private async open(chatId: string, link: LinkRow, person: Person, lang: Lang) {
    const t = bot(lang);
    const branches = await this.allowedBranches(link, person, "orders");
    if (branches === null) return void (await this.sender.sendToChat(chatId, { html: t.noReports }));
    if (!branches.length) return void (await this.sender.sendToChat(chatId, { html: t.noBranch }));
    for (const b of branches.slice(0, MAX_BRANCH_MESSAGES)) {
      const o = await this.reports.openOrders(b.id);
      await this.sender.sendToChat(chatId, { html: openOrdersText(lang, b.name, o.orders, o) }, link.id);
    }
  }

  // ── buttons ──────────────────────────────────────────────────────────────

  private async onButton(q: TelegramCallbackQuery) {
    const data = q.data ?? "";
    const msg = q.message;
    const chatId = msg ? String(msg.chat.id) : String(q.from.id);
    const chatLinks = await this.links.forChat(chatId);
    const lang = this.langFor(chatLinks, q.from.language_code);
    const t = bot(lang);

    if (data.startsWith("lang:")) {
      const next = asLang(data.slice(5));
      if (!chatLinks.length) return void (await this.api.answerCallback(q.id, t.notLinkedHere, true));
      for (const l of chatLinks) await this.links.update(l.id, { language: next });
      await this.api.answerCallback(q.id);
      if (msg) await this.api.editMessage(chatId, msg.message_id, bot(next).languageSet);
      return;
    }

    if (data.startsWith("as:")) {
      const link = chatLinks.find((l) => l.branch_id && (l.kind === "staff_group" || l.kind === "person"));
      if (!link?.branch_id) return void (await this.api.answerCallback(q.id, t.notLinkedHere, true));
      this.assist.dismiss(link.branch_id, data.slice(3));
      await this.api.answerCallback(q.id);
      if (msg) {
        const who = [q.from.first_name, q.from.last_name].filter(Boolean).join(" ") || (q.from.username ? `@${q.from.username}` : "—");
        await this.api.editMessage(chatId, msg.message_id, assistTakenText(lang, esc(msg.text ?? ""), who));
      }
      return;
    }

    if (data.startsWith("cl:")) {
      const [, action, id] = data.split(":");
      // Only in the owner's own chat, by the owner.
      const link = msg?.chat.type === "private" ? chatLinks.find((l) => l.kind === "person" && l.user_id) : undefined;
      const person = link?.user_id ? await this.links.person(link.user_id) : null;
      if (!link || !person || !person.isOwner || !person.isActive || String(q.from.id) !== link.chat_id) {
        return void (await this.api.answerCallback(q.id, t.notAllowed, true));
      }
      try {
        await runWithTenant(
          { businessId: link.business_id, branchId: null, scope: "owner", userId: person.id, username: person.name, role: person.role, signedIn: true },
          () => (action === "a" ? this.cleanup.approve(id) : this.cleanup.reject(id)),
        );
        await this.api.answerCallback(q.id);
        if (msg) await this.api.editMessage(chatId, msg.message_id, approvalDoneText(lang, esc(msg.text ?? ""), action === "a", person.name));
      } catch (err) {
        await this.api.answerCallback(q.id, t.alreadyHandled, true);
        if (msg) await this.api.editMessage(chatId, msg.message_id, `${esc(msg.text ?? "")}\n\n<i>${esc(t.alreadyHandled)}</i>`);
        this.logger.log(`Cleanup ${action} from Telegram refused: ${(err as Error)?.message}`);
      }
      return;
    }

    await this.api.answerCallback(q.id);
  }

  // ── the bot was added to / removed from a group ──────────────────────────

  private async onMembership(m: NonNullable<TelegramUpdate["my_chat_member"]>) {
    const status = m.new_chat_member?.status;
    if (status === "left" || status === "kicked") {
      await this.links.markGone(String(m.chat.id), "The bot was removed from this group. Connect again to turn alerts back on.");
    }
  }
}
