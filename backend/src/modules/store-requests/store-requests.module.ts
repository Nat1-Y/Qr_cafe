import { Module } from "@nestjs/common";
import { InventoryModule } from "../inventory/inventory.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { OrderModule } from "../order/order.module";
import { RolePermissionsModule } from "../role-permissions/role-permissions.module";
import { RequestPrinterService } from "./request-printer.service";
import { RequestPrintsController } from "./request-prints.controller";
import { StoreRequestsController } from "./store-requests.controller";
import { StoreRequestsService } from "./store-requests.service";

@Module({
  imports: [InventoryModule, NotificationsModule, OrderModule, RolePermissionsModule],
  controllers: [StoreRequestsController, RequestPrintsController],
  providers: [StoreRequestsService, RequestPrinterService],
})
export class StoreRequestsModule {}
