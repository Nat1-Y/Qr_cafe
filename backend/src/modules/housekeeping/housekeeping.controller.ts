import { Body, Controller, Delete, Get, Param, Post, Put, Query } from "@nestjs/common";
import { ApiOperation, ApiQuery, ApiTags } from "@nestjs/swagger";
import { RequirePermission } from "../../common/permissions/require-permission.decorator";
import { HousekeepingService } from "./housekeeping.service";

// Housekeeping: the cafe cleaning list. Everyone with the Housekeeping
// permission sees it and taps "Done"; changing the list is for the owner and
// managers (checked in HousekeepingService).
@ApiTags("housekeeping")
@RequirePermission("housekeeping")
@Controller("housekeeping")
export class HousekeepingController {
  constructor(private readonly housekeeping: HousekeepingService) {}

  @ApiOperation({ summary: "The cleaning list with what is done today / this week" })
  @Get()
  async today() {
    return { status: "success", data: await this.housekeeping.today() };
  }

  @ApiOperation({ summary: "What was done (and missed) each day" })
  @ApiQuery({ name: "from", required: false, description: "First day, YYYY-MM-DD (default: 6 days before `to`)" })
  @ApiQuery({ name: "to", required: false, description: "Last day, YYYY-MM-DD (default: today)" })
  @ApiQuery({ name: "days", required: false, description: "Without `from`: how many days back (default 7)" })
  @Get("history")
  async history(@Query("from") from?: string, @Query("to") to?: string, @Query("days") days?: string) {
    return { status: "success", data: await this.housekeeping.history(from, to, days) };
  }

  @ApiOperation({ summary: "Add a job to the list" })
  @Post("jobs")
  async createJob(@Body() body: any) {
    const job = await this.housekeeping.createJob(body);
    return { status: "success", message: "Job added", data: { job } };
  }

  @ApiOperation({ summary: "Add the starting list of common cleaning jobs" })
  @Post("jobs/starter")
  async addStarter() {
    const data = await this.housekeeping.addStarterJobs();
    return { status: "success", message: data.added ? "Jobs added" : "These jobs are already on the list", data };
  }

  @ApiOperation({ summary: "Change a job's name, place or how often" })
  @Put("jobs/:id")
  async updateJob(@Param("id") id: string, @Body() body: any) {
    const job = await this.housekeeping.updateJob(id, body);
    return { status: "success", message: "Saved", data: { job } };
  }

  @ApiOperation({ summary: "Move a job up or down the list" })
  @Put("jobs/:id/move")
  async moveJob(@Param("id") id: string, @Body() body: any) {
    return { status: "success", data: await this.housekeeping.moveJob(id, body?.direction) };
  }

  @ApiOperation({ summary: "Take a job off the list (its history stays)" })
  @Delete("jobs/:id")
  async removeJob(@Param("id") id: string) {
    return { status: "success", message: "Job removed", data: await this.housekeeping.removeJob(id) };
  }

  @ApiOperation({ summary: "Mark a job done" })
  @Post("jobs/:id/done")
  async markDone(@Param("id") id: string, @Body() body: any) {
    const done = await this.housekeeping.markDone(id, body);
    return { status: "success", message: "Done", data: { done } };
  }

  @ApiOperation({ summary: "Take back a Done tapped by mistake" })
  @Delete("done/:id")
  async undoDone(@Param("id") id: string) {
    return { status: "success", message: "Taken back", data: await this.housekeeping.undoDone(id) };
  }
}
