import { Body, Controller, Get, Param, Post, Put, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { StoreRequestsService } from "./store-requests.service";

// Storekeeper Item requests and Purchase requests. Who may do each step is
// checked in the service (by role and by the person's stores).
@ApiTags("store-requests")
@Controller("store-requests")
export class StoreRequestsController {
  constructor(private readonly service: StoreRequestsService) {}

  @ApiOperation({ summary: "List requests: scope mine | todo | all, kind item | purchase" })
  @Get()
  async list(@Query("scope") scope?: string, @Query("kind") kind?: string) {
    return { status: "success", data: await this.service.list(scope || "all", kind) };
  }

  @ApiOperation({ summary: "Stores and their items, for the request forms" })
  @Get("catalog")
  async catalog() {
    return { status: "success", data: await this.service.catalog() };
  }

  @Get("summary")
  async summary() {
    return { status: "success", data: await this.service.summary() };
  }

  @ApiOperation({ summary: "Owner: is Workflow A (prices and one-by-one buying) on?" })
  @Get("steps")
  async steps() {
    return { status: "success", data: await this.service.steps() };
  }

  @ApiOperation({ summary: "Owner: turn Workflow A on or off, body { workflow_a: boolean }" })
  @Put("steps")
  async setSteps(@Body() body: any) {
    return { status: "success", message: "Saved", data: await this.service.setSteps(body) };
  }

  @Get(":id")
  async get(@Param("id") id: string) {
    return { status: "success", data: { request: await this.service.get(id) } };
  }

  @Post()
  async create(@Body() body: any) {
    return { status: "success", message: "Request sent", data: { request: await this.service.create(body) } };
  }

  @ApiOperation({ summary: "Fix a sent-back request and send it again" })
  @Put(":id")
  async resend(@Param("id") id: string, @Body() body: any) {
    return { status: "success", message: "Request sent again", data: { request: await this.service.resend(id, body) } };
  }

  @ApiOperation({
    summary:
      "Approve. The giving store's keeper may send items [{ id, quantity }] to change the amounts. Workflow A: the owner sends prices [{ id, unit_price }]",
  })
  @Post(":id/approve")
  async approve(@Param("id") id: string, @Body() body: any) {
    return {
      status: "success",
      message: "Approved",
      data: { request: await this.service.approve(id, body?.items, body?.prices) },
    };
  }

  @ApiOperation({ summary: "Workflow A: the purchaser ticks one item, body { line_id, bought }" })
  @Post(":id/tick")
  async tick(@Param("id") id: string, @Body() body: any) {
    return { status: "success", message: "Saved", data: { request: await this.service.tick(id, body?.line_id, body?.bought) } };
  }

  @Post(":id/send-back")
  async sendBack(@Param("id") id: string, @Body() body: any) {
    return { status: "success", message: "Sent back", data: { request: await this.service.sendBack(id, body?.note) } };
  }

  @Post(":id/cancel")
  async cancel(@Param("id") id: string) {
    return { status: "success", message: "Request cancelled", data: { request: await this.service.cancel(id) } };
  }

  @Post(":id/bought")
  async bought(@Param("id") id: string, @Body() body: any) {
    return { status: "success", message: "Marked as bought", data: { request: await this.service.bought(id, body?.note) } };
  }

  @Post(":id/receive")
  async receive(@Param("id") id: string) {
    return { status: "success", message: "Received", data: { request: await this.service.receive(id) } };
  }
}
