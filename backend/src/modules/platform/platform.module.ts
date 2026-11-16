import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { BrandingModule } from "../branding/branding.module";
import { PaymentModule } from "../payment/payment.module";
import { PlatformController } from "./platform.controller";
import { PlatformService } from "./platform.service";

@Module({
  imports: [AuthModule, BrandingModule, PaymentModule],
  controllers: [PlatformController],
  providers: [PlatformService],
})
export class PlatformModule {}
