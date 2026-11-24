import { Module } from "@nestjs/common";
import { OrderModule } from "../order/order.module";
import { PaymentModule } from "../payment/payment.module";
import { DataCleanupModule } from "../data-cleanup/data-cleanup.module";
import { TelegramCoreModule } from "./telegram-core.module";
import { TelegramBotService } from "./telegram-bot.service";
import { TelegramWatcher } from "./telegram-watcher.service";
import { TelegramTransport } from "./telegram-transport.service";
import { TelegramController } from "./telegram.controller";
import { TelegramPlatformController } from "./telegram-platform.controller";
import { TelegramWebhookController } from "./telegram-webhook.controller";

// Telegram alerts for owners, managers and staff groups. See docs/TELEGRAM.md.
@Module({
  imports: [TelegramCoreModule, OrderModule, PaymentModule, DataCleanupModule],
  controllers: [TelegramController, TelegramPlatformController, TelegramWebhookController],
  providers: [TelegramBotService, TelegramWatcher, TelegramTransport],
  exports: [TelegramBotService, TelegramWatcher, TelegramTransport],
})
export class TelegramModule {}
