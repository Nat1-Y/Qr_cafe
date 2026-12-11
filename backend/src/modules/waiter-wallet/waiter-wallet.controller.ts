import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query } from "@nestjs/common";
import { ApiOperation, ApiQuery, ApiTags } from "@nestjs/swagger";
import { WaiterWalletService } from "./waiter-wallet.service";

// Waiter wallet: money a waiter gets for each item they sell. The owner sets
// the money per item and pays the waiters; each waiter sees only their own
// wallet (/waiter-wallet/me). Owner checks are in WaiterWalletService.
@ApiTags("waiter-wallet")
@Controller("waiter-wallet")
export class WaiterWalletController {
  constructor(private readonly wallet: WaiterWalletService) {}

  @ApiOperation({ summary: "My own wallet (the signed-in waiter)" })
  @ApiQuery({ name: "from", required: false, description: "YYYY-MM-DD, default today" })
  @ApiQuery({ name: "to", required: false, description: "YYYY-MM-DD, default = from" })
  @Get("me")
  async mine(@Query("from") from?: string, @Query("to") to?: string) {
    return { status: "success", data: await this.wallet.mine(from, to) };
  }

  @ApiOperation({ summary: "Every waiter with what is in their wallet (owner)" })
  @Get()
  async overview() {
    return { status: "success", data: await this.wallet.overview() };
  }

  @ApiOperation({ summary: "Money per item (owner)" })
  @Get("rewards")
  async getRewards() {
    return { status: "success", data: await this.wallet.getRewards() };
  }

  @ApiOperation({ summary: "Save money per item; counts from today (owner)" })
  @Put("rewards")
  async saveRewards(@Body() body: any) {
    return { status: "success", message: "Saved", data: await this.wallet.saveRewards(body?.rewards) };
  }

  @ApiOperation({ summary: "One waiter's wallet (owner)" })
  @Get("waiters/:id")
  async waiter(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return { status: "success", data: await this.wallet.waiterDetail(id, from, to) };
  }

  @ApiOperation({ summary: "Write down money paid to a waiter (owner)" })
  @Post("waiters/:id/payouts")
  async pay(@Param("id", new ParseUUIDPipe()) id: string, @Body() body: any) {
    return { status: "success", message: "Payment saved", data: await this.wallet.addPayout(id, body) };
  }

  @ApiOperation({ summary: "Take back a payment written by mistake (owner)" })
  @Delete("payouts/:id")
  async unpay(@Param("id", new ParseUUIDPipe()) id: string) {
    return { status: "success", message: "Payment taken back", data: await this.wallet.removePayout(id) };
  }
}
