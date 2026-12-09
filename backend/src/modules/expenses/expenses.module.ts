import { Module } from "@nestjs/common";
import { ExpensesController } from "./expenses.controller";
import { ExpensesService } from "./expenses.service";
import { ExpenseProfitService } from "./expense-profit.service";

@Module({
  controllers: [ExpensesController],
  providers: [ExpensesService, ExpenseProfitService],
  exports: [ExpensesService],
})
export class ExpensesModule {}
