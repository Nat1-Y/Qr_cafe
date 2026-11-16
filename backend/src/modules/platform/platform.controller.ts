import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { PlatformService } from "./platform.service";
import { PlatformGuard } from "./platform.guard";
import { BrandingService } from "../branding/branding.service";
import { GatewayConfigService, GATEWAY_DEFS, GATEWAY_IDS } from "../payment/providers/gateway-config.service";
import { PaymentProviderRegistry } from "../payment/providers/payment-provider.registry";
import { getTenant } from "../../common/tenant/tenant-context";

@ApiTags("platform")
@ApiBearerAuth()
@UseGuards(PlatformGuard)
@Controller("platform")
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly branding: BrandingService,
    private readonly gateways: GatewayConfigService,
    private readonly registry: PaymentProviderRegistry,
  ) {}

  @ApiOperation({ summary: "Online payment gateways guests pay through (secrets masked)" })
  @Get("payment-gateways")
  async listPaymentGateways() {
    return { status: "success", data: await this.gateways.describe() };
  }

  @ApiOperation({ summary: "Set up or switch a payment gateway on/off (Chapa, EthSwitch)" })
  @Put("payment-gateways/:id")
  async updatePaymentGateway(@Param("id") id: string, @Body() body: any) {
    const actor = getTenant()?.userId ?? null;
    const saved = await this.gateways.update(id, { enabled: body?.enabled, fields: body?.fields }, actor);
    // Which settings changed — never their values.
    const changed = body?.fields && typeof body.fields === "object" ? Object.keys(body.fields) : [];
    await this.platform.recordPaymentGatewayChange(GATEWAY_DEFS[saved.id].name, {
      enabled: saved.enabled,
      changed_fields: changed,
    });
    return { status: "success", data: await this.gateways.describe() };
  }

  @ApiOperation({ summary: "Check a payment gateway's saved keys work" })
  @Post("payment-gateways/:id/test")
  async testPaymentGateway(@Param("id") id: string) {
    if (!(GATEWAY_IDS as string[]).includes(id)) {
      return { status: "success", data: { ok: false, message: "Unknown payment gateway." } };
    }
    const provider = this.registry.get(id);
    const result = provider?.testConnection
      ? await provider.testConnection()
      : { ok: false, message: "This gateway can't be tested." };
    return { status: "success", data: result };
  }

  @ApiOperation({
    summary: "Platform payment settings: the API's public address (gateway notices) and, for testing, pay at the counter",
  })
  @Put("payment-gateways-settings")
  async updatePaymentSettings(@Body() body: any) {
    const actor = getTenant()?.userId ?? null;
    if (body && "public_api_url" in body) {
      const url = await this.gateways.setPublicApiUrl(body.public_api_url ?? null, actor);
      await this.platform.recordPaymentGatewayChange("Payment notices address", { public_api_url: url });
    }
    if (body && "counter_enabled" in body) {
      const enabled = await this.gateways.setCounterEnabled(body.counter_enabled, actor);
      await this.platform.recordPaymentGatewayChange("Pay at the counter (testing)", { enabled });
    }
    return { status: "success", data: await this.gateways.describe() };
  }

  @ApiOperation({ summary: "Platform-wide counts" })
  @Get("overview")
  overview() {
    return this.platform.overview();
  }

  @ApiOperation({ summary: "List all businesses" })
  @Get("businesses")
  listBusinesses() {
    return this.platform.listBusinesses();
  }

  @ApiOperation({
    summary: "Date-filtered monitoring analytics across businesses/branches",
  })
  @Get("analytics")
  analytics(
    @Query("business_id") businessId?: string,
    @Query("branch_id") branchId?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.platform.analytics({
      business_id: businessId,
      branch_id: branchId,
      from,
      to,
    });
  }

  @ApiOperation({ summary: "All users across the platform, grouped by business" })
  @Get("users")
  listUsers() {
    return this.platform.listAllUsers();
  }

  @ApiOperation({ summary: "Create a user under a business (and branch)" })
  @Post("users")
  createUser(@Body() body: any) {
    return this.platform.createUser(body);
  }

  @ApiOperation({ summary: "Reset a user's password" })
  @Post("users/:id/reset-password")
  resetUserPassword(@Param("id") id: string, @Body() body: any) {
    return this.platform.resetUserPassword(id, body?.password);
  }

  @ApiOperation({ summary: "Enable or disable a user account" })
  @Patch("users/:id")
  updateUser(@Param("id") id: string, @Body() body: any) {
    return this.platform.setUserActive(id, !!body?.is_active);
  }

  @ApiOperation({ summary: "Delete a user account" })
  @Delete("users/:id")
  deleteUser(@Param("id") id: string) {
    return this.platform.deleteUser(id);
  }

  @ApiOperation({ summary: "All enrolled devices with online state" })
  @Get("devices")
  listDevices() {
    return this.platform.listDevices();
  }

  @ApiOperation({ summary: "Recent super-admin audit log" })
  @Get("audit")
  listAudit() {
    return this.platform.listAudit();
  }

  @ApiOperation({ summary: "Create a business and provision its owner" })
  @Post("businesses")
  createBusiness(@Body() body: any) {
    return this.platform.createBusiness(body);
  }

  @ApiOperation({ summary: "Get a business with its branches and owner" })
  @Get("businesses/:id")
  getBusiness(@Param("id") id: string) {
    return this.platform.getBusiness(id);
  }

  @ApiOperation({ summary: "Sign in as this business's owner (impersonation)" })
  @Post("businesses/:id/impersonate")
  impersonate(@Param("id") id: string) {
    return this.platform.impersonateOwner(id);
  }

  @ApiOperation({ summary: "Update a business (plan, limits, suspend)" })
  @Patch("businesses/:id")
  updateBusiness(@Param("id") id: string, @Body() body: any) {
    return this.platform.updateBusiness(id, body);
  }

  @ApiOperation({ summary: "Set a business's brand colour (null = platform colour)" })
  @Put("businesses/:id/brand")
  async setBrand(@Param("id") id: string, @Body() body: any) {
    const brand = await this.branding.setColor(id, body?.color);
    await this.platform.recordBrandChange(id, { color: brand.color });
    return { status: "success", data: { brand } };
  }

  @ApiOperation({ summary: "Upload a business's logo (the picture bytes, already resized)" })
  @Put("businesses/:id/brand/logo")
  async putBrandLogo(@Param("id") id: string, @Body() body: unknown) {
    const brand = await this.branding.putLogo(id, body);
    await this.platform.recordBrandChange(id, { logo: "uploaded" });
    return { status: "success", data: { brand } };
  }

  @ApiOperation({ summary: "Remove a business's logo" })
  @Delete("businesses/:id/brand/logo")
  async deleteBrandLogo(@Param("id") id: string) {
    const brand = await this.branding.removeLogo(id);
    await this.platform.recordBrandChange(id, { logo: "removed" });
    return { status: "success", data: { brand } };
  }

  @ApiOperation({ summary: "Create a branch under a business" })
  @Post("businesses/:id/branches")
  createBranch(@Param("id") id: string, @Body() body: any) {
    return this.platform.createBranch(id, body);
  }

  @ApiOperation({ summary: "Delete a branch" })
  @Delete("businesses/:id/branches/:branchId")
  deleteBranch(
    @Param("id") id: string,
    @Param("branchId") branchId: string,
  ) {
    return this.platform.deleteBranch(id, branchId);
  }

  @ApiOperation({ summary: "Delete a business and all its branches/staff" })
  @Delete("businesses/:id")
  deleteBusiness(@Param("id") id: string) {
    return this.platform.deleteBusiness(id);
  }
}
