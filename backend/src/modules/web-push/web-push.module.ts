import { Module } from "@nestjs/common";
import { StaffPushService } from "./staff-push.service";
import { WebPushService } from "./web-push.service";

// Alerts on a person's phone while the web app is closed (Web Push). See
// docs/NOTIFICATIONS.md.
@Module({
  providers: [WebPushService, StaffPushService],
  exports: [WebPushService, StaffPushService],
})
export class WebPushModule {}
