import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module";
import { HousekeepingController } from "./housekeeping.controller";
import { HousekeepingProblemsController } from "./housekeeping-problems.controller";
import { HousekeepingProblemsService } from "./housekeeping-problems.service";
import { HousekeepingService } from "./housekeeping.service";

@Module({
  imports: [NotificationsModule],
  controllers: [HousekeepingController, HousekeepingProblemsController],
  providers: [HousekeepingService, HousekeepingProblemsService],
})
export class HousekeepingModule {}
