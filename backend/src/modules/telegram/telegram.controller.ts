import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { systemSettings } from "../../db/tables/system-settings.table";
import { mainCategories } from "../../db/tables/main-categories.table";
import { users } from "../../db/tables/users.table";
import { RequirePermission } from "../../common/permissions/require-permission.decorator";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { getTenant, requireBranchId, requireBusinessId } from "../../common/tenant/tenant-context";
import { TelegramConfigService } from "./telegram-config.service";
import { TelegramLinksService, type LinkRow } from "./telegram-links.service";
import { TelegramSender } from "./telegram-sender.service";
import { TelegramReportsService } from "./telegram-reports.service";
import { TelegramWatcher } from "./telegram-watcher.service";
import {
  ALERT_BY_ID,
  LINK_KINDS,
  alertStates,
  alertsForKind,
  kitchenSections,
  validateBranchSettings,
  type AlertId,
  type LinkKind,
} from "./telegram-alerts";
import { bot } from "./telegram-text";
import { asLang, LANGS } from "./telegram-types";

/**
 * Owner settings › Telegram: connect people and groups, pick their alerts,
 * set the limits. Owners see and change everything in the business; a
 * manager sees this branch, connects their own Telegram and changes only
 * their own alerts (and this branch's groups if they may change settings).
 */
@ApiTags("settings")
@RequirePermission("settings")
@Controller("telegram")
export class TelegramController {
  constructor(
    private readonly config: TelegramConfigService,
    private readonly links: TelegramLinksService,
    private readonly sender: TelegramSender,
    private readonly reports: TelegramReportsService,
    private readonly watcher: TelegramWatcher,
  ) {}

  private caller() {
    const t = getTenant();
    const isOwner = t?.scope === "owner" || t?.scope === "platform" || isAllAccessRole(t?.role ?? null);
    return { userId: t?.userId ?? null, isOwner, businessId: requireBusinessId(), branchId: requireBranchId() };
  }

  @Get()
  async get() {
    const c = this.caller();
    const cfg = await this.config.get();
    const me = c.userId ? await this.links.person(c.userId) : null;
    const all = await this.links.forBusiness(c.businessId);
    // Owners: every person in the business and this branch's groups.
    // Managers: their own link, and this branch's groups and people.
    const visible = all.filter((l) =>
      l.kind === "person"
        ? c.isOwner || l.user_id === c.userId || l.branch_id === c.branchId
        : l.branch_id === c.branchId,
    );
    const people = await this.peopleById(visible.map((l) => l.user_id).filter((v): v is string => !!v));
    const sections = await db
      .select({ slug: mainCategories.slug, name: mainCategories.name })
      .from(mainCategories)
      .where(eq(mainCategories.branch_id, c.branchId))
      .orderBy(asc(mainCategories.display_order), asc(mainCategories.name));
    const branch = await this.reports.branch(c.branchId);

    return {
      status: "success",
      data: {
        bot: { ready: cfg.enabled && !!cfg.token, username: cfg.bot?.username ?? null },
        branch: branch ? { id: branch.id, name: branch.name } : null,
        can_connect_self: this.links.canHavePersonalAlerts(me) || c.isOwner,
        is_owner: c.isOwner,
        me_link_id: visible.find((l) => l.kind === "person" && l.user_id === c.userId)?.id ?? null,
        settings: await this.watcher.settings(c.branchId),
        alerts: LINK_KINDS.map((kind) => ({
          kind,
          alerts: alertsForKind(kind).map((a) => ({
            id: a.id,
            label: a.label,
            description: a.description,
            owner_only: !!a.ownerOnly,
          })),
        })),
        sections: sections.filter((s) => !!s.slug),
        links: visible
          .sort((a, b) => a.created_at.getTime() - b.created_at.getTime())
          .map((l) => this.toDto(l, c, people.get(l.user_id ?? ""))),
      },
    };
  }

  @Put("settings")
  async saveSettings(@Body() body: Record<string, unknown>) {
    const c = this.caller();
    let writes: Array<[string, string]>;
    try {
      writes = validateBranchSettings(body ?? {});
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
    for (const [key, value] of writes) {
      await db
        .insert(systemSettings)
        .values({ business_id: c.businessId, branch_id: c.branchId, key, value })
        .onConflictDoUpdate({ target: [systemSettings.branch_id, systemSettings.key], set: { value, updated_at: new Date() } });
    }
    return { status: "success", data: { settings: await this.watcher.settings(c.branchId) } };
  }

  /** A one-time link that connects a chat: the person's own, or a group for this branch. */
  @Post("connect")
  async connect(@Body() body: { kind?: string }) {
    const c = this.caller();
    const kind = body?.kind as LinkKind;
    if (!LINK_KINDS.includes(kind)) throw new BadRequestException("Choose what to connect.");
    const cfg = await this.config.get();
    if (!cfg.enabled || !cfg.token || !cfg.bot?.username) {
      throw new ConflictException("Telegram is not set up yet. Ask the platform admin to add the bot.");
    }
    if (kind === "person") {
      const me = c.userId ? await this.links.person(c.userId) : null;
      if (!me || me.businessId !== c.businessId || !(this.links.canHavePersonalAlerts(me) || c.isOwner)) {
        throw new ForbiddenException("Telegram alerts are for owners and managers. Staff use the café's staff group.");
      }
      const { code, expiresAt } = await this.links.createCode({
        kind,
        businessId: c.businessId,
        // The owner's alerts cover every branch; a manager's, their branch.
        branchId: me.isOwner || c.isOwner ? null : c.branchId,
        userId: me.id,
        createdBy: me.id,
      });
      return { status: "success", data: { url: `https://t.me/${cfg.bot.username}?start=${code}`, code, expires_at: expiresAt } };
    }
    const { code, expiresAt } = await this.links.createCode({
      kind,
      businessId: c.businessId,
      branchId: c.branchId,
      userId: null,
      createdBy: c.userId,
    });
    return {
      status: "success",
      data: { url: `https://t.me/${cfg.bot.username}?startgroup=${code}`, code, expires_at: expiresAt },
    };
  }

  @Patch("links/:id")
  async updateLink(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() body: { alerts?: Record<string, unknown>; sections?: unknown; language?: unknown; is_active?: unknown },
  ) {
    const c = this.caller();
    const link = await this.editable(id, c);
    const kind = link.kind as LinkKind;
    const saved = { ...((link.alerts ?? {}) as Record<string, unknown>) };
    if (body?.alerts !== undefined) {
      if (!body.alerts || typeof body.alerts !== "object") throw new BadRequestException("Choose which alerts to get.");
      for (const [key, value] of Object.entries(body.alerts)) {
        const def = ALERT_BY_ID.get(key as AlertId);
        if (!def || def.kinds[kind] === undefined) throw new BadRequestException("Choose alerts from the list.");
        if (typeof value !== "boolean") throw new BadRequestException("Choose on or off.");
        saved[key] = value;
      }
    }
    if (body?.sections !== undefined) {
      if (kind !== "kitchen_group") throw new BadRequestException("Only kitchen groups have sections.");
      if (!Array.isArray(body.sections) || body.sections.some((s) => typeof s !== "string")) {
        throw new BadRequestException("Choose sections from the list.");
      }
      saved.sections = [...new Set(body.sections as string[])].slice(0, 50);
    }
    const patch: Partial<LinkRow> = { alerts: saved };
    if (body?.language !== undefined) {
      if (!LANGS.includes(body.language as never)) throw new BadRequestException("Choose English or Amharic.");
      patch.language = asLang(body.language);
    }
    if (body?.is_active !== undefined) {
      if (typeof body.is_active !== "boolean") throw new BadRequestException("Choose on or off.");
      patch.is_active = body.is_active;
      if (body.is_active) patch.last_error = null;
    }
    const updated = await this.links.update(link.id, patch);
    const people = await this.peopleById(updated?.user_id ? [updated.user_id] : []);
    return { status: "success", data: { link: updated ? this.toDto(updated, c, people.get(updated.user_id ?? "")) : null } };
  }

  @Delete("links/:id")
  async removeLink(@Param("id", new ParseUUIDPipe()) id: string) {
    const c = this.caller();
    const link = await this.editable(id, c);
    if (link.is_active && (await this.sender.ready())) {
      const branch = link.branch_id ? await this.reports.branch(link.branch_id) : null;
      const biz = branch?.businessName ?? (await this.reports.businessBranches(link.business_id))[0]?.businessName ?? "";
      await this.sender.sendToChat(link.chat_id, { html: bot(asLang(link.language)).removed(biz) }).catch(() => undefined);
    }
    await this.links.remove(link.id);
    return { status: "success", data: { removed: true } };
  }

  @Post("links/:id/test")
  async test(@Param("id", new ParseUUIDPipe()) id: string) {
    const c = this.caller();
    const link = await this.editable(id, c);
    if (!(await this.sender.ready())) {
      return { status: "success", data: { ok: false, message: "Telegram is not set up yet. Ask the platform admin." } };
    }
    if (!link.is_active) {
      return { status: "success", data: { ok: false, message: "This chat is switched off. Switch it on first." } };
    }
    const res = await this.sender.sendToChat(link.chat_id, { html: bot(asLang(link.language)).test }, link.id);
    return {
      status: "success",
      data: res.ok
        ? { ok: true, message: "Sent. Check Telegram." }
        : {
            ok: false,
            message: res.chatGone
              ? "Telegram can't reach this chat (the bot was blocked or removed). Connect it again."
              : `Couldn't send: ${res.description ?? "no answer from Telegram"}`,
          },
    };
  }

  // ── helpers ──────────────────────────────────────────────────────────────

  /** A link the caller may change: their own, or (owner / settings) this branch's groups. */
  private async editable(id: string, c: ReturnType<TelegramController["caller"]>): Promise<LinkRow> {
    const link = await this.links.byId(id);
    if (!link || link.business_id !== c.businessId) throw new NotFoundException("We couldn't find that chat.");
    if (c.isOwner) return link;
    if (link.kind === "person") {
      if (link.user_id === c.userId) return link;
      throw new ForbiddenException("Only the owner can change someone else's alerts.");
    }
    if (link.branch_id === c.branchId) return link;
    throw new NotFoundException("We couldn't find that chat.");
  }

  private async peopleById(ids: string[]) {
    const map = new Map<string, { id: string; name: string; role: string | null }>();
    if (!ids.length) return map;
    const rows = await db.select().from(users).where(and(inArray(users.id, [...new Set(ids)])));
    for (const u of rows) {
      const name = [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.name || u.username || "—";
      map.set(u.id, { id: u.id, name, role: u.role ?? null });
    }
    return map;
  }

  private toDto(
    l: LinkRow,
    c: ReturnType<TelegramController["caller"]>,
    person?: { id: string; name: string; role: string | null },
  ) {
    const kind = l.kind as LinkKind;
    const mine = l.kind === "person" && l.user_id === c.userId;
    return {
      id: l.id,
      kind,
      chat_title: l.chat_title,
      language: asLang(l.language),
      alerts: alertStates(kind, l.alerts as Record<string, unknown>),
      sections: kind === "kitchen_group" ? kitchenSections(l.alerts as Record<string, unknown>) : [],
      is_active: l.is_active,
      last_error: l.last_error,
      branch_id: l.branch_id,
      all_branches: kind === "person" && !l.branch_id,
      person: person ?? null,
      mine,
      can_edit: c.isOwner || mine || (kind !== "person" && l.branch_id === c.branchId),
      created_at: l.created_at,
      last_sent_at: l.last_sent_at,
    };
  }
}
