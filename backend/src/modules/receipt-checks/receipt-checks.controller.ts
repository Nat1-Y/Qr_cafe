import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ReceiptChecksService } from "./receipt-checks.service";

// Bulk receipt check: the owner (Daily work › Check receipts) and waiters
// (waiter portal). Owner and waiter rules live in ReceiptChecksService.
@ApiTags("receipt-checks")
@Controller("receipt-checks")
export class ReceiptChecksController {
  constructor(private readonly checks: ReceiptChecksService) {}

  @ApiOperation({ summary: "The signed-in waiter's own bank accounts (not the café's)" })
  @Get("accounts")
  async myAccounts() {
    return { status: "success", data: await this.checks.myAccounts() };
  }

  @ApiOperation({ summary: "Save the signed-in waiter's own bank accounts" })
  @Put("accounts")
  async saveAccounts(@Body() body: Record<string, unknown> | null) {
    return { status: "success", message: "Saved", data: await this.checks.saveMyAccounts(body) };
  }

  @ApiOperation({ summary: "The signed-in waiter's money to get, verified sent, and left to send today" })
  @Get("mine")
  async myMoney() {
    return { status: "success", data: await this.checks.myMoney() };
  }

  @ApiOperation({ summary: "Waiters the owner can open on the Waiters tab" })
  @Get("waiters")
  async waiters(@Query("from") from?: string, @Query("to") to?: string) {
    if (from && to) return { status: "success", data: await this.checks.listWaiterMoney(from, to) };
    return { status: "success", data: await this.checks.listWaiters() };
  }

  @ApiOperation({ summary: "One waiter, or all waiters: money to get, receipts sent, amount left, and café accounts, by day" })
  @Get("waiters/:id")
  async waiterSummary(@Param("id") id: string, @Query("from") from?: string, @Query("to") to?: string) {
    return { status: "success", data: await this.checks.waiterSummary(id, from, to) };
  }

  @ApiOperation({ summary: "Waiter income history: each day on its own, or all time" })
  @Get("waiters/:id/history")
  async waiterHistory(
    @Param("id") id: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("all") all?: string,
  ) {
    return { status: "success", data: await this.checks.incomeHistory(id, from, to, all === "1") };
  }

  @ApiOperation({ summary: "Waiter verify: real payment to the waiter's account or the café. Does not send." })
  @Post("verify")
  @HttpCode(200)
  async verify(@Body() body: { method?: unknown; reference?: unknown; file_name?: unknown } | null) {
    return { status: "success", data: await this.checks.verify(body) };
  }

  @ApiOperation({ summary: "Check one transfer receipt with its bank: valid, duplicate or failed (with the reason)" })
  @Post()
  @HttpCode(200)
  async check(@Body() body: { method?: unknown; reference?: unknown; file_name?: unknown } | null) {
    return { status: "success", data: await this.checks.check(body) };
  }
}
