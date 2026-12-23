import { Module } from "@nestjs/common";
import { RolePermissionsModule } from "../role-permissions/role-permissions.module";
import { TelegramApi } from "./telegram-api";
import { TelegramConfigService } from "./telegram-config.service";
import { TelegramLinksService } from "./telegram-links.service";
import { TelegramSender } from "./telegram-sender.service";
import { TelegramNotifier } from "./telegram-notifier.service";
import { TelegramReportsService } from "./telegram-reports.service";
import { TelegramOrderLog } from "./telegram-order-log.service";

// The sending side of Telegram alerts, with no dependency on orders, so the
// orders gateway can use it (OrderModule imports this module; TelegramModule
// adds the bot, the scheduler and the dashboard API on top).
@Module({
  imports: [RolePermissionsModule],
  providers: [TelegramApi, TelegramConfigService, TelegramLinksService, TelegramSender, TelegramNotifier, TelegramReportsService, TelegramOrderLog],
  exports: [TelegramApi, TelegramConfigService, TelegramLinksService, TelegramSender, TelegramNotifier, TelegramReportsService, TelegramOrderLog],
})
export class TelegramCoreModule {}
