import { Module } from "@nestjs/common";
import { OrderModule } from "../order/order.module";
import { SettingsModule } from "../settings/settings.module";
import { WebPushModule } from "../web-push/web-push.module";
import { PlatformScreensController, ScreensController } from "./screens.controller";
import { ScreensService } from "./screens.service";

// Order tablets in the kitchen and bar, instead of printed tickets.
@Module({
  imports: [OrderModule, SettingsModule, WebPushModule],
  controllers: [ScreensController, PlatformScreensController],
  providers: [ScreensService],
})
export class ScreensModule {}
