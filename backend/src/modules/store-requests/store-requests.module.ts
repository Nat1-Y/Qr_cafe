import { Module } from "@nestjs/common";
import { InventoryModule } from "../inventory/inventory.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { StoreRequestsController } from "./store-requests.controller";
import { StoreRequestsService } from "./store-requests.service";

@Module({
  imports: [InventoryModule, NotificationsModule],
  controllers: [StoreRequestsController],
  providers: [StoreRequestsService],
})
export class StoreRequestsModule {}
