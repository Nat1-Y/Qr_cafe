import { Body, Controller, Delete, Get, HttpException, Param, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { ATTEMPT_RULES, AttemptRule, attemptLimiter } from "../../common/security/attempt-limiter";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { DevicesService } from "./devices.service";
import { ForAnyStaff, RequirePermission } from "../../common/permissions/require-permission.decorator";

@ApiTags("devices")
@RequirePermission("devices")
@Controller("devices")
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  @ApiOperation({
    summary: "List the devices enrolled to a branch (owner/platform)",
  })
  @Get()
  list(@Query("branch_id") branchId: string) {
    return this.devicesService.listForBranch(branchId);
  }

  @ApiOperation({
    summary: "Get a branch's current reusable enrollment code (owner/platform)",
  })
  @Get("enrollment-codes")
  getEnrollmentCode(@Query("branch_id") branchId: string) {
    return this.devicesService.getEnrollmentCode(branchId);
  }

  @ApiOperation({
    summary: "Set/rotate a branch's reusable enrollment code (owner/platform)",
  })
  @Post("enrollment-codes")
  rotateEnrollmentCode(@Body() body: { branch_id: string }) {
    return this.devicesService.rotateEnrollmentCode(body?.branch_id);
  }

  @ApiOperation({
    summary: "Redeem a branch enrollment code for a long-lived device token",
  })
  @Post("enroll")
  async enroll(
    @Body() body: { code: string; device_name?: string; business_slug?: string; kind?: string },
    @Req() req: Request,
  ) {
    // The setup code is the only secret here, so wrong codes are counted.
    const checks: Array<[string, AttemptRule]> = [[`enroll:ip:${req.ip}`, ATTEMPT_RULES.enrollPerIp]];
    attemptLimiter.assertAllowed(checks);
    try {
      return await this.devicesService.enroll(body?.code, body?.device_name, body?.business_slug, body?.kind);
    } catch (err) {
      if (err instanceof HttpException && err.getStatus() === 400) attemptLimiter.fail(checks);
      throw err;
    }
  }

  @ApiOperation({
    summary: "A phone scanned a person's sign-in QR code: set it up for their branch",
  })
  // The code itself is the key. Someone else already signed in on this tablet
  // (a storekeeper, the order tablet) must not stop the next person's scan.
  @ForAnyStaff()
  @Post("person-code")
  async redeemPersonCode(@Body() body: { code: string }, @Req() req: Request) {
    const checks: Array<[string, AttemptRule]> = [[`enroll:ip:${req.ip}`, ATTEMPT_RULES.enrollPerIp]];
    attemptLimiter.assertAllowed(checks);
    try {
      return await this.devicesService.redeemPersonCode(body?.code);
    } catch (err) {
      if (err instanceof HttpException && err.getStatus() === 400) attemptLimiter.fail(checks);
      throw err;
    }
  }

  @ApiOperation({
    summary: "Kick out (remove) an enrolled device (owner/platform)",
  })
  @Delete(":id")
  remove(@Param("id") id: string, @Query("branch_id") branchId: string) {
    return this.devicesService.removeDevice(id, branchId);
  }
}
