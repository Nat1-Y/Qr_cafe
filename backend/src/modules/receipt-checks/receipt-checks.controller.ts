import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ReceiptChecksService } from "./receipt-checks.service";

// The owner's bulk receipt check (Daily work › Check receipts). Owner only:
// the check is in ReceiptChecksService.
@ApiTags("receipt-checks")
@Controller("receipt-checks")
export class ReceiptChecksController {
  constructor(private readonly checks: ReceiptChecksService) {}

  @ApiOperation({ summary: "Check one transfer receipt with its bank: valid, duplicate or failed (with the reason)" })
  @Post()
  @HttpCode(200)
  async check(@Body() body: { method?: unknown; reference?: unknown; file_name?: unknown } | null) {
    return { status: "success", data: await this.checks.check(body) };
  }
}
