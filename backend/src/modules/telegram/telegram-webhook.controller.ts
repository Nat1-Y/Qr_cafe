import { Body, Controller, HttpCode, Post, Req, UnauthorizedException } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { timingSafeEqual } from "crypto";
import type { Request } from "express";
import { TelegramConfigService } from "./telegram-config.service";
import { TelegramBotService } from "./telegram-bot.service";
import type { TelegramUpdate } from "./telegram-api";

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Telegram calls this with every message and button press for the bot.
 * Telegram sends back the secret we gave it when the webhook was set, in a
 * header; a call without it changes nothing.
 */
@ApiExcludeController()
@Controller("public/telegram")
export class TelegramWebhookController {
  constructor(
    private readonly config: TelegramConfigService,
    private readonly bot: TelegramBotService,
  ) {}

  @Post("webhook")
  @HttpCode(200)
  async webhook(@Req() req: Request, @Body() body: TelegramUpdate) {
    const cfg = await this.config.get();
    const given = String(req.headers["x-telegram-bot-api-secret-token"] ?? "");
    if (!cfg.webhookSecret || !given || !sameSecret(given, cfg.webhookSecret)) {
      throw new UnauthorizedException("Not from Telegram.");
    }
    if (body && typeof body === "object" && typeof body.update_id === "number") {
      await this.bot.handleUpdate(body);
    }
    return { ok: true };
  }
}
