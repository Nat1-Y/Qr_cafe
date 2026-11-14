import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Req, Res, UseFilters } from "@nestjs/common";
import { ApiBearerAuth, ApiExcludeController, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { getTenant } from "../../common/tenant/tenant-context";
import { PublicExceptionFilter } from "../customer/public-exception.filter";
import { BrandingService } from "./branding.service";

/** The signed-in business's look, for every staff screen (dashboard, waiter, cashier). */
@ApiTags("branding")
@ApiBearerAuth()
@Controller("branding")
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  @ApiOperation({ summary: "Logo, colour and name of the signed-in business (null = platform look)" })
  @Get()
  async mine() {
    const t = getTenant();
    // Platform admins always see the platform's own look, even with a business
    // picked in the switcher. Signing in as an owner (impersonation) carries
    // that owner's business, so they then see the business's look.
    const data = t?.scope === "platform" ? null : await this.branding.forBusiness(t?.businessId);
    return { status: "success", data };
  }
}

/** Business logos for <img> tags: public, like the guest page's own logo. */
@ApiExcludeController()
@UseFilters(PublicExceptionFilter)
@Controller("public/brand")
export class PublicBrandController {
  constructor(private readonly branding: BrandingService) {}

  /** Name and look for a business's own sign-in page. Declared before :businessId/logo. */
  @Get("by-slug/:slug")
  async bySlug(@Param("slug") slug: string, @Res({ passthrough: true }) res: Response) {
    const data = await this.branding.bySlug(slug);
    if (!data) throw new NotFoundException("We couldn't find this business's sign-in page.");
    res.setHeader("Cache-Control", "public, max-age=60");
    return { status: "success", data };
  }

  @Get(":businessId/logo")
  async logo(@Param("businessId", new ParseUUIDPipe()) businessId: string, @Req() req: Request, @Res() res: Response) {
    const img = await this.branding.logo(businessId);
    if (!img) throw new NotFoundException("This business has no logo.");
    res.setHeader("Content-Type", img.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    // Versioned addresses (?v=…) never change, so they can be kept for a year.
    res.setHeader("Cache-Control", req.query.v ? "public, max-age=31536000, immutable" : "public, max-age=300");
    res.send(img.bytes);
  }
}
