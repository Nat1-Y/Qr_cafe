import { Module } from "@nestjs/common";
import { BrandingController, PublicBrandController } from "./branding.controller";
import { BrandingService } from "./branding.service";

// Per-business logo + brand colour: read by every signed-in screen and the
// guest page, set by platform admins (see PlatformController).
@Module({
  controllers: [BrandingController, PublicBrandController],
  providers: [BrandingService],
  exports: [BrandingService],
})
export class BrandingModule {}
