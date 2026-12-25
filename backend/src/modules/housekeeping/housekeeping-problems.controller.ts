import { Body, Controller, Delete, Get, Header, Param, Post, Req, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { RequirePermission } from "../../common/permissions/require-permission.decorator";
import { HousekeepingProblemsService } from "./housekeeping-problems.service";

// Places that are not clean, sent with a photo to one person. For the owner,
// managers, supervisors and housekeepers (checked in the service).
@ApiTags("housekeeping")
@RequirePermission("housekeeping")
@Controller("housekeeping")
export class HousekeepingProblemsController {
  constructor(private readonly problems: HousekeepingProblemsService) {}

  @ApiOperation({ summary: "Problems not clean yet, the newest cleaned ones, and who to send to" })
  @Get("problems")
  async list() {
    return { status: "success", data: await this.problems.list() };
  }

  @ApiOperation({ summary: "Upload a photo (the picture's own bytes); use its id in the next step" })
  @Post("photos")
  async savePhoto(@Req() req: Request) {
    return { status: "success", data: await this.problems.savePhoto(req.body) };
  }

  @ApiOperation({ summary: "One photo" })
  @Header("X-Content-Type-Options", "nosniff")
  @Get("photos/:id")
  async photo(@Param("id") id: string, @Res() res: Response) {
    const { mime, bytes } = await this.problems.photo(id);
    res.setHeader("Content-Type", mime);
    res.setHeader("Cache-Control", "private, max-age=604800, immutable");
    res.end(bytes);
  }

  @ApiOperation({ summary: "Send a place that is not clean to someone" })
  @Post("problems")
  async send(@Body() body: any) {
    return { status: "success", message: "Sent", data: await this.problems.send(body) };
  }

  @ApiOperation({ summary: "Give it to someone else" })
  @Post("problems/:id/pass")
  async pass(@Param("id") id: string, @Body() body: any) {
    return { status: "success", message: "Sent", data: await this.problems.pass(id, body) };
  }

  @ApiOperation({ summary: "It is clean now (photo and note are optional)" })
  @Post("problems/:id/cleaned")
  async cleaned(@Param("id") id: string, @Body() body: any) {
    return { status: "success", message: "Cleaned", data: await this.problems.cleaned(id, body) };
  }

  @ApiOperation({ summary: "Still not clean: send it back to the same person" })
  @Post("problems/:id/not-clean")
  async notClean(@Param("id") id: string, @Body() body: any) {
    return { status: "success", message: "Sent back", data: await this.problems.notClean(id, body) };
  }

  @ApiOperation({ summary: "Take back a problem sent by mistake" })
  @Delete("problems/:id")
  async remove(@Param("id") id: string) {
    return { status: "success", message: "Taken back", data: await this.problems.remove(id) };
  }
}
