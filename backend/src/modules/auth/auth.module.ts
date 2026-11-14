import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuthService } from "./auth.service";
import { AuthController } from "./auth.controller";
import { AdminSignInService } from "./admin-sign-in.service";
import { UsersModule } from "../users/users.module";
import { SettingsModule } from "../settings/settings.module";
import { BrandingModule } from "../branding/branding.module";
import { jwtSecret } from "../../common/config/secrets";

@Module({
  imports: [
    UsersModule,
    SettingsModule,
    BrandingModule,
    JwtModule.registerAsync({
      useFactory: () => ({ secret: jwtSecret(), signOptions: { expiresIn: "8h" } }),
    }),
  ],
  providers: [AuthService, AdminSignInService],
  controllers: [AuthController],
  exports: [AuthService],
})
export class AuthModule {}
