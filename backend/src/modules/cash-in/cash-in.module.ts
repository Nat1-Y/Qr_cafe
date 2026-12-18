import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module";
import { CashInController } from "./cash-in.controller";
import { CashInService } from "./cash-in.service";

@Module({
  imports: [NotificationsModule],
  controllers: [CashInController],
  providers: [CashInService],
})
export class CashInModule {}
