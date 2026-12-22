import { Body, Controller, Get, Param, Post, Put, Query } from "@nestjs/common";
import { ApiOperation, ApiQuery, ApiTags } from "@nestjs/swagger";
import { CashInService } from "./cash-in.service";

// Cash in: the control person takes each cashier's cash at closing time.
// The owner opens it each night (switch). Role checks are in CashInService.
@ApiTags("cash-in")
@Controller("cash-in")
export class CashInController {
  constructor(private readonly cash: CashInService) {}

  @ApiOperation({ summary: "Cash each cashier has to hand over now (control person or owner)" })
  @Get("today")
  async today() {
    return { status: "success", data: await this.cash.today() };
  }

  @ApiOperation({ summary: "I received the cash from one cashier (control person or owner)" })
  @Post("receive")
  async receive(@Body() body: any) {
    return { status: "success", message: "Saved", data: await this.cash.receive(body) };
  }

  @ApiOperation({ summary: "Write a small expense I paid; the owner gets an alert (control person or owner)" })
  @Post("expenses")
  async addExpense(@Body() body: any) {
    return { status: "success", message: "Expense saved", data: await this.cash.addExpense(body) };
  }

  @ApiOperation({ summary: "The expenses I wrote today (control person or owner)" })
  @Get("expenses")
  async myExpenses() {
    return { status: "success", data: await this.cash.myExpenses() };
  }

  @ApiOperation({ summary: "Fix an expense I wrote today; owner and F&B manager get an alert (control person or owner)" })
  @Put("expenses/:id")
  async updateExpense(@Param("id") id: string, @Body() body: any) {
    return { status: "success", message: "Expense changed", data: await this.cash.updateExpense(id, body) };
  }

  @ApiOperation({ summary: "Every expense the control person wrote in a time window (owner or F&B manager)" })
  @ApiQuery({ name: "from", required: false, description: "YYYY-MM-DD" })
  @ApiQuery({ name: "to", required: false, description: "YYYY-MM-DD" })
  @Get("control-expenses")
  async controlExpenses(@Query("from") from?: string, @Query("to") to?: string) {
    return { status: "success", data: await this.cash.controlExpenses(from, to) };
  }

  @ApiOperation({ summary: "Let the control person see the cash now, or stop it (owner)" })
  @Put("switch")
  async setSwitch(@Body() body: any) {
    return { status: "success", data: await this.cash.setSwitch(body?.on === true) };
  }

  @ApiOperation({ summary: "Every handover in a time window (owner or F&B manager)" })
  @ApiQuery({ name: "from", required: false, description: "YYYY-MM-DD" })
  @ApiQuery({ name: "to", required: false, description: "YYYY-MM-DD" })
  @Get("history")
  async history(@Query("from") from?: string, @Query("to") to?: string) {
    return { status: "success", data: await this.cash.history(from, to) };
  }
}
