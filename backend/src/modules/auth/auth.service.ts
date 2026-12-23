import { Injectable } from "@nestjs/common";
import { JwtService, type JwtSignOptions } from "@nestjs/jwt";
import { UsersService } from "../users/users.service";

@Injectable()
export class AuthService {
  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
  ) {}

  async validateUser(username: string, pass: string) {
    const user = await this.usersService.authenticate(username, pass);
    if (user && user.is_active) {
      // strip sensitive fields
      const { password_hash, ...safe } = user;
      return safe;
    }
    return null;
  }

  async login(
    user: any,
    impersonatedBy?: { id: string; username: string },
    /** How long the sign-in lasts. Default: the module's 8 hours. */
    expiresIn?: JwtSignOptions["expiresIn"],
    /** Ties the sign-in to one paired device (see TenantMiddleware). */
    deviceId?: string | null,
    /** Kitchen/bar tablet: the web sends this person to the tablet screen. */
    screen?: boolean,
  ) {
    // Platform super admins have no business and may cross tenants; owners act on
    // any branch of their business; everyone else is pinned to a single branch.
    const scope =
      user.role === "super_admin"
        ? "platform"
        : user.role === "owner" || user.role === "business_admin"
          ? "owner"
          : "branch";
    const payload = {
      sub: user.id,
      username: user.username,
      role: user.role,
      role_id: user.role_id,
      business_id: user.business_id ?? null,
      branch_id: user.branch_id ?? null,
      scope,
      ...(deviceId ? { device_id: deviceId } : {}),
      ...(screen ? { screen: true } : {}),
      // Set only when a super admin is impersonating this user (see
      // PlatformService.impersonateOwner) — never affects auth/scope
      // resolution, it's purely a traceability marker for the audit trail.
      ...(impersonatedBy
        ? {
            impersonated_by: impersonatedBy.id,
            impersonated_by_username: impersonatedBy.username,
          }
        : {}),
    };
    return {
      access_token: expiresIn
        ? this.jwtService.sign(payload, { expiresIn })
        : this.jwtService.sign(payload),
    };
  }
}
