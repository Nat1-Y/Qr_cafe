import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from "@nestjs/swagger";
import { PlatformGuard } from "../platform/platform.guard";
import { ScreensService } from "./screens.service";

// Order tablets in the kitchen and bar. Role checks are in ScreensService.
@ApiTags("screens")
@Controller("screens")
export class ScreensController {
  constructor(private readonly screens: ScreensService) {}

  @ApiOperation({ summary: "Tablet sections of this branch, and who can use them (owner or manager)" })
  @Get("setup")
  async setup() {
    return { status: "success", data: await this.screens.setup() };
  }

  @ApiOperation({ summary: "Save this branch's tablet sections (owner or manager)" })
  @Put("setup")
  async save(@Body() body: unknown) {
    return { status: "success", message: "Saved", data: await this.screens.saveScreens(body) };
  }

  @ApiOperation({ summary: "The orders on my tablet (owners and managers can pick a tablet)" })
  @ApiQuery({ name: "tablet", required: false })
  @Get("mine")
  async mine(@Query("tablet") tablet?: string) {
    return { status: "success", data: await this.screens.mine(tablet) };
  }

  @ApiOperation({ summary: "Start, Ready or Undo one order on a tablet" })
  @Post("orders/:id")
  async mark(@Param("id") id: string, @Body() body: { screen_id?: unknown; status?: unknown; items?: unknown }) {
    return { status: "success", data: await this.screens.mark(id, body ?? {}) };
  }
}

// The platform admin chooses, per business: printer or tablet.
@ApiTags("platform")
@ApiBearerAuth()
@UseGuards(PlatformGuard)
@Controller("platform/businesses")
export class PlatformScreensController {
  constructor(private readonly screens: ScreensService) {}

  @ApiOperation({ summary: "Does this business get orders on a printer or a tablet?" })
  @Get(":id/order-screen")
  async get(@Param("id") id: string) {
    return { status: "success", data: await this.screens.getMode(id) };
  }

  @ApiOperation({ summary: "Choose printer or tablet for this business" })
  @Put(":id/order-screen")
  async set(@Param("id") id: string, @Body() body: { mode?: unknown }) {
    const { mode } = await this.screens.setMode(id, body?.mode);
    return { status: "success", data: { mode } };
  }
}
