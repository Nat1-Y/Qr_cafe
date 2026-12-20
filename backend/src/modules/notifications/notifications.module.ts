import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { jwtSecret } from "../../common/config/secrets";
import { TelegramCoreModule } from "../telegram/telegram-core.module";
import { ExpenseProfitService } from "../expenses/expense-profit.service";
import { WebPushModule } from "../web-push/web-push.module";
import { NotificationsController } from "./notifications.controller";
import { NotificationsGateway } from "./notifications.gateway";
import { NotificationsService } from "./notifications.service";
import { NotificationsWatcher } from "./notifications-watcher.service";

// The bell in the web app (saved per person, pushed live) and the watcher that
// fills it for Buying, cleaning, transfers, profit, debts and staff fines. The
// same events also go to Telegram (see docs/NOTIFICATIONS.md).
@Module({
  imports: [
    TelegramCoreModule,
    WebPushModule,
    JwtModule.registerAsync({ useFactory: () => ({ secret: jwtSecret() }) }),
  ],
  controllers: [NotificationsController],
  providers: [NotificationsGateway, NotificationsService, NotificationsWatcher, ExpenseProfitService],
  exports: [NotificationsService, NotificationsWatcher],
})
export class NotificationsModule {}
