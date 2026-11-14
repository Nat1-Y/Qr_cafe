import { Controller, Get, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import db from "../../db/drizzle";

@ApiTags("health")
@Controller("health")
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  @ApiOperation({ summary: "Check API and database health" })
  @Get()
  async status() {
    try {
      await db.execute("SELECT 1");
    } catch (err) {
      // The details stay in the server log; the caller only learns "not ready".
      this.logger.error("Health check: database not reachable", err as Error);
      throw new ServiceUnavailableException({ status: "error" });
    }
    return { status: "ok" };
  }
}
