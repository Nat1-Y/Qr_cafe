import { Module } from "@nestjs/common";
import { ProcurementController } from "./procurement.controller";
import { ProcurementService } from "./procurement.service";
import { ProcurementMoneyService } from "./procurement-money.service";

@Module({
  controllers: [ProcurementController],
  providers: [ProcurementService, ProcurementMoneyService],
})
export class ProcurementModule {}
