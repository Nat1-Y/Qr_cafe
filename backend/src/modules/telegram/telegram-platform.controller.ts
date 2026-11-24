import { Body, Controller, Get, Post, Put, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { db } from "../../db/drizzle";
import { platformAuditLogs } from "../../db/tables/platform-audit-logs.table";
import { getTenant } from "../../common/tenant/tenant-context";
import { PlatformGuard } from "../platform/platform.guard";
import { GatewayConfigService } from "../payment/providers/gateway-config.service";
import { TelegramApi } from "./telegram-api";
import { TelegramConfigService } from "./telegram-config.service";
import { TelegramTransport } from "./telegram-transport.service";

/** Platform › Telegram bot: the one bot every business uses. */
@ApiTags("platform")
@ApiBearerAuth()
@UseGuards(PlatformGuard)
@Controller("platform/telegram")
export class TelegramPlatformController {
  constructor(
    private readonly config: TelegramConfigService,
    private readonly transport: TelegramTransport,
    private readonly gateways: GatewayConfigService,
    private readonly api: TelegramApi,
  ) {}

  private async describe() {
    return this.config.describe(await this.gateways.publicApiUrl());
  }

  @ApiOperation({ summary: "The Telegram bot's settings (token masked)" })
  @Get()
  async get() {
    return { status: "success", data: await this.describe() };
  }

  @ApiOperation({ summary: "Save the bot token and/or switch the bot on or off" })
  @Put()
  async update(@Body() body: { token?: string; enabled?: boolean }) {
    const tenant = getTenant();
    await this.config.update({ token: body?.token, enabled: body?.enabled }, tenant?.userId ?? null);
    await this.transport.apply(true);
    await this.audit({
      token_changed: body?.token !== undefined,
      ...(body?.enabled !== undefined ? { enabled: body.enabled } : {}),
    });
    return { status: "success", data: await this.describe() };
  }

  @ApiOperation({ summary: "Check the saved token with Telegram" })
  @Post("test")
  async test() {
    const cfg = await this.config.get();
    if (!cfg.token) return { status: "success", data: { ok: false, message: "Save a bot token first." } };
    const me = await this.api.call<{ username: string; first_name: string }>("getMe", {}, { token: cfg.token });
    if (!me.ok || !me.result) {
      return {
        status: "success",
        data: { ok: false, message: `Telegram did not accept the token: ${me.description ?? "no answer"}` },
      };
    }
    await this.transport.apply(true);
    const after = await this.config.get();
    const how =
      after.mode === "webhook"
        ? "Telegram sends messages to this server's public address."
        : "This server asks Telegram for new messages every few seconds (no public https address is set).";
    return {
      status: "success",
      data: { ok: true, message: `Working. The bot is @${me.result.username} (${me.result.first_name}). ${how}` },
    };
  }

  private async audit(metadata: Record<string, unknown>) {
    try {
      const actor = getTenant();
      await db.insert(platformAuditLogs).values({
        actor_user_id: actor?.userId ?? null,
        actor_username: actor?.username ?? null,
        action: "telegram.bot",
        target_type: "telegram_bot",
        target_label: "Telegram bot",
        metadata,
      });
    } catch {
      // The change itself is saved; a missing history line is not worth a 500.
    }
  }
}
