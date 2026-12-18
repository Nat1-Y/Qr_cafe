import { Module } from "@nestjs/common";
import { ReceiptChecksController } from "./receipt-checks.controller";
import { ReceiptChecksService } from "./receipt-checks.service";

@Module({
  controllers: [ReceiptChecksController],
  providers: [ReceiptChecksService],
})
export class ReceiptChecksModule {}
