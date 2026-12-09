import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { ExpensesService } from "./expenses.service";
import { ExpenseProfitService } from "./expense-profit.service";
import { RequirePermission } from "../../common/permissions/require-permission.decorator";

@ApiTags("expenses")
@RequirePermission("expenses")
@Controller("expenses")
export class ExpensesController {
  constructor(
    private readonly expensesService: ExpensesService,
    private readonly profitService: ExpenseProfitService,
  ) {}

  @Get()
  async getAll(
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("category") category?: string,
  ) {
    const expenses = await this.expensesService.findAll({ from, to, category });
    return { status: "success", data: { expenses, count: expenses.length } };
  }

  @Get("summary")
  async getSummary(@Query("from") from?: string, @Query("to") to?: string) {
    const summary = await this.expensesService.summary({ from, to });
    return { status: "success", data: summary };
  }

  // Cost percents (Rent 5%, Salaries 15%, ...) taken from each day's sales.
  @Get("percents")
  async getPercents() {
    return { status: "success", data: await this.profitService.getPercents() };
  }

  @Put("percents")
  async savePercents(@Body() body: any) {
    const data = await this.profitService.savePercents(body?.rules);
    return { status: "success", message: "Percents saved", data };
  }

  // Profit for each day: paid sales − cost percents − expenses written down.
  @Get("profit")
  async getProfit(@Query("from") from?: string, @Query("to") to?: string) {
    return { status: "success", data: await this.profitService.profit(from, to) };
  }

  @Get(":id")
  async getOne(@Param("id") id: string) {
    const expense = await this.expensesService.findById(id);
    return { status: "success", data: { expense } };
  }

  @Post()
  async create(@Body() body: any) {
    const expense = await this.expensesService.create(body);
    return {
      status: "success",
      message: "Expense saved",
      data: { expense },
    };
  }

  @Put(":id")
  async update(@Param("id") id: string, @Body() body: any) {
    const expense = await this.expensesService.update(id, body);
    return { status: "success", message: "Expense saved", data: { expense } };
  }

  @Delete(":id")
  async remove(@Param("id") id: string) {
    const expense = await this.expensesService.remove(id);
    return { status: "success", message: "Expense deleted", data: { expense } };
  }
}
