import { Module } from "@nestjs/common";
import { OrderService } from "./order.service";
import { OrderController } from "./order.controller";
import { OrderInventoryService } from "./order-inventory.service";
import { ZReportService } from "./z-report.service";
import { OrdersGateway } from "./orders.gateway";
import { AssistService } from "./assist.service";
import { TelegramCoreModule } from "../telegram/telegram-core.module";

@Module({
  imports: [TelegramCoreModule],
  providers: [
    OrderService,
    OrderInventoryService,
    ZReportService,
    OrdersGateway,
    AssistService,
  ],
  controllers: [OrderController],
  exports: [
    OrderService,
    OrderInventoryService,
    ZReportService,
    OrdersGateway,
    AssistService,
  ],
})
export class OrderModule {}
