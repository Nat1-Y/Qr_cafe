import {
  BadRequestException,
  Controller,
  HttpException,
  Logger,
  Post,
  Body,
  UnauthorizedException,
  Get,
  Param,
  Put,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { getTenant } from "../../common/tenant/tenant-context";
import { sectionsFromMeta } from "../../common/permissions/cashier-sections";
import {
  ATTEMPT_RULES,
  AttemptRule,
  attemptLimiter,
} from "../../common/security/attempt-limiter";
import {
  AllowSelf,
  RequirePermission,
} from "../../common/permissions/require-permission.decorator";
import {
  ApiBody,
  ApiOperation,
  ApiOkResponse,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import { AuthService } from "./auth.service";
import { AdminSignInService } from "./admin-sign-in.service";
import { UsersService } from "../users/users.service";
import { SettingsService } from "../settings/settings.service";
import { screenOfPerson } from "../screens/screen-store";
import { isScreenRole } from "../screens/screen-rules";
import { BrandingService } from "../branding/branding.service";
import {
  AdminLoginRequestDto,
  AuthLoginResponseDto,
  AuthProfileResponseDto,
  AuthUserResponseDto,
  LoginRequestDto,
  LogoutResponseDto,
  PinLoginRequestDto,
  RegisterUserRequestDto,
  StaffLoginRequestDto,
  UpdateProfileRequestDto,
} from "./dto/auth.dto";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private authService: AuthService,
    private usersService: UsersService,
    private settingsService: SettingsService,
    private branding: BrandingService,
    private adminSignIn: AdminSignInService,
  ) {}

  private readonly logger = new Logger(AuthController.name);

  /**
   * The sign-in token. Kitchen and bar staff on an order tablet stay signed
   * in on that tablet (like waiter phones), so the screen never logs out in
   * the middle of service. Everyone else: the usual sign-in.
   */
  private async signInFor(user: any): Promise<{ token: { access_token: string }; screen: boolean }> {
    const deviceId = getTenant()?.deviceId;
    // A Tablet person always gets the tablet (even before the owner puts them
    // on one: the tablet page then says so), never the dashboard.
    const onTablet =
      isScreenRole(user.role) ||
      (!AuthController.OWNER_ROLES.has(user.role) && !!(await screenOfPerson(user).catch(() => null)));
    if (onTablet && deviceId) {
      return {
        token: await this.authService.login(user, undefined, AuthController.WAITER_PHONE_SESSION, deviceId, true),
        screen: true,
      };
    }
    return { token: await this.authService.login(user, undefined, undefined, null, onTablet), screen: onTablet };
  }

  private getServerTime() {
    return new Date().toISOString();
  }

  // Floor staff sign in for a shift; their sign-in lasts as long as one.
  private static readonly STAFF_SESSION = "12h";
  // Waiters stay signed in on their phone until they sign out. Such a sign-in
  // works on that phone only, and stops when the phone is removed or the
  // waiter is turned off (TenantMiddleware checks both).
  private static readonly WAITER_PHONE_SESSION = "365d";
  // Platform admins can enter every business, so their sign-in is short.
  private static readonly ADMIN_SESSION = "2h";
  private static readonly WRONG = "Wrong username, password or PIN.";
  private static readonly WRONG_ADMIN = "Wrong username or password.";
  private static readonly NEEDS_DEVICE = "Set up this device for your branch first, then sign in.";
  private static readonly OWNERS_ONLY = "This sign-in is for owners. Staff, please use the staff sign-in.";
  private static readonly STAFF_ONLY = "This sign-in is for staff. Owners, please use the owner sign-in.";
  // Owner-tier accounts: the only ones the owner sign-in page lets in.
  private static readonly OWNER_ROLES = new Set(["owner", "business_admin"]);

  /**
   * The counters one sign-in try is held against: the account being tried,
   * the device it came from, and the network address. Wrong tries count on
   * all three; a right one clears the account. Throws 429 when locked.
   */
  private guardAttempt(req: Request, account: unknown) {
    const t = getTenant();
    const name = (typeof account === "string" ? account : "").trim().toLowerCase().slice(0, 200);
    const accountKey = `login:acct:${t?.branchId ?? "-"}:${name}`;
    const checks: Array<[string, AttemptRule]> = [
      [accountKey, ATTEMPT_RULES.loginPerAccount],
      [`login:ip:${req.ip}`, ATTEMPT_RULES.loginPerIp],
    ];
    if (t?.deviceId) checks.push([`login:dev:${t.deviceId}`, ATTEMPT_RULES.loginPerDevice]);
    try {
      attemptLimiter.assertAllowed(checks);
    } catch (err) {
      this.logger.warn(`Sign-in locked after too many wrong tries (account "${name}", address ${req.ip})`);
      throw err;
    }
    return {
      failed: () => attemptLimiter.fail(checks),
      passed: () => attemptLimiter.succeed(accountKey),
    };
  }

  private requireText(value: unknown, max = 200): string {
    if (typeof value !== "string" || !value || value.length > max) {
      throw new UnauthorizedException(AuthController.WRONG);
    }
    return value;
  }

  // Days of past payment/order history this user's role may view, resolved for
  // their branch. null = unlimited (back-office roles). Clients (offline desktop
  // POS, web cashier/waiter) persist this from the login response and apply the
  // same window everywhere.
  private async resolveLookback(user: any): Promise<number | null> {
    try {
      return await this.settingsService.resolveHistoryLookbackForBranch(
        user?.branch_id ?? null,
        user?.role ?? null,
      );
    } catch {
      return null;
    }
  }

  @ApiOperation({ summary: "Authenticate a user with username and password" })
  @ApiBody({ type: LoginRequestDto })
  @ApiOkResponse({ type: AuthLoginResponseDto })
  @Post("login")
  async login(@Body() body: LoginRequestDto, @Req() req: Request) {
    const username = this.requireText(body?.username);
    const password = this.requireText(body?.password, 1000);
    const attempt = this.guardAttempt(req, username);
    // On a business's own sign-in page only that business's people get in.
    let onlyBusinessId: string | undefined;
    if (body.business_slug !== undefined && body.business_slug !== null && body.business_slug !== "") {
      const page = await this.branding.bySlug(String(body.business_slug));
      if (!page) throw new UnauthorizedException("This sign-in page doesn't exist any more. Ask for your new link.");
      onlyBusinessId = page.business.id;
    }
    // The password picks the account: one username can belong to several
    // cross-branch accounts (e.g. two businesses' owners). Platform admins are
    // never among them: they sign in at /auth/admin/login only.
    // The owner page lets owners in only, and the staff page staff only. This
    // is checked here, not just in the web page, so staff can never come away
    // from the owner page with a sign-in.
    const portal = body.portal === "owner" || body.portal === "staff" ? body.portal : undefined;
    const isOwner = (role: string) => AuthController.OWNER_ROLES.has(role);
    const roleAllowed =
      portal === "owner" ? isOwner : portal === "staff" ? (role: string) => !isOwner(role) : undefined;
    const user = await this.usersService.authenticate(
      username,
      password,
      onlyBusinessId,
      "business",
      roleAllowed,
    );
    if (!user) {
      // Right username and password, wrong page: say which page to use.
      if (portal && (await this.usersService.authenticate(username, password, onlyBusinessId))) {
        attempt.passed();
        throw new UnauthorizedException(
          portal === "owner" ? AuthController.OWNERS_ONLY : AuthController.STAFF_ONLY,
        );
      }
      attempt.failed();
      throw new UnauthorizedException(AuthController.WRONG);
    }
    attempt.passed();
    if (!user.is_active)
      throw new UnauthorizedException("This account is turned off. Ask your manager.");
    const { token, screen } = await this.signInFor(user);
    return {
      status: "success",
      message: "Signed in",
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        full_name: `${user.first_name || ""} ${user.last_name || ""}`.trim(),
        ...(screen ? { screen: true } : {}),
        history_lookback_days: await this.resolveLookback(user),
      },
      token,
      server_time: this.getServerTime(),
    };
  }

  /**
   * The platform admin's own sign-in, with username and password. Nobody else
   * gets in here, and platform admins get in nowhere else. Wrong passwords are
   * counted like everywhere else; every sign-in is written down (and emailed
   * when that is set up).
   */
  @ApiOperation({ summary: "Platform admin sign-in" })
  @ApiBody({ type: AdminLoginRequestDto })
  @Post("admin/login")
  async adminLogin(@Body() body: AdminLoginRequestDto, @Req() req: Request) {
    const username = this.requireText(body?.username);
    const password = this.requireText(body?.password, 1000);
    const attempt = this.guardAttempt(req, `admin:${username}`);
    const user = await this.usersService.authenticate(username, password, undefined, "platform");
    if (!user) {
      attempt.failed();
      throw new UnauthorizedException(AuthController.WRONG_ADMIN);
    }
    attempt.passed();
    if (!user.is_active) throw new UnauthorizedException("This account is turned off.");

    const token = await this.authService.login(user, undefined, AuthController.ADMIN_SESSION);
    // The activity list and the email notice must not slow the sign-in down.
    void this.adminSignIn
      .recordSignIn(user, { ip: req.ip, userAgent: String(req.headers["user-agent"] ?? "") })
      .catch(() => undefined);
    return {
      status: "success",
      message: "Signed in",
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        full_name: `${user.first_name || ""} ${user.last_name || ""}`.trim(),
        history_lookback_days: null,
      },
      token,
      server_time: this.getServerTime(),
    };
  }

  /**
   * The branch staff member this name + secret opens, for PIN and staff
   * sign-in. Staff are only found on a paired device (its token names the
   * branch). Several people can share a name; the secret picks which one.
   */
  private async staffSignIn(
    req: Request,
    name: unknown,
    secret: unknown,
    check: (user: any, secret: string) => Promise<boolean>,
  ) {
    const cleanName = this.requireText(name);
    const cleanSecret = this.requireText(secret, 1000);
    if (!getTenant()?.branchId) throw new UnauthorizedException(AuthController.NEEDS_DEVICE);
    const attempt = this.guardAttempt(req, cleanName);

    let turnedOff = false;
    for (const candidate of await this.usersService.findStaffByName(cleanName)) {
      if (!(await check(candidate, cleanSecret))) continue;
      if (candidate.is_active) {
        attempt.passed();
        return candidate;
      }
      turnedOff = true;
    }
    if (turnedOff) {
      attempt.passed();
      throw new UnauthorizedException("This account is turned off. Ask your manager.");
    }
    attempt.failed();
    throw new UnauthorizedException(AuthController.WRONG);
  }

  @ApiOperation({ summary: "Authenticate a user with PIN and display name" })
  @ApiBody({ type: PinLoginRequestDto })
  @ApiOkResponse({ type: AuthUserResponseDto })
  @Post("pin-login")
  async pinLogin(@Body() body: PinLoginRequestDto, @Req() req: Request) {
    const user = await this.staffSignIn(req, body?.name, body?.pin, (u, pin) =>
      this.usersService.verifyPin(u, pin),
    );
    const deviceId = getTenant()?.deviceId;
    const onTablet = isScreenRole(user.role) || !!(await screenOfPerson(user).catch(() => null));
    const token =
      (user.role === "cafe_waiter" || onTablet) && deviceId
        ? await this.authService.login(user, undefined, AuthController.WAITER_PHONE_SESSION, deviceId, onTablet)
        : await this.authService.login(user, undefined, AuthController.STAFF_SESSION, null, onTablet);
    return {
      status: "success",
      message: "Signed in",
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        full_name: `${user.first_name || ""} ${user.last_name || ""}`.trim(),
        // Departments a cashier is attached to (empty = sees all). Lets the web
        // cashier portal scope its queue and settle only its share.
        departments: sectionsFromMeta(user.meta),
        ...(onTablet ? { screen: true } : {}),
        history_lookback_days: await this.resolveLookback(user),
      },
      token,
      server_time: this.getServerTime(),
    };
  }

  /**
   * PIN sign-in on a person's own phone, set up with their sign-in QR code:
   * the phone already knows who they are, so they type only the PIN. Wrong
   * PINs count against the same account lock as the username sign-in.
   */
  @ApiOperation({ summary: "Sign in on a phone set up with a person's QR code" })
  @Post("person-login")
  async personLogin(@Body() body: { user_id: string; pin: string }, @Req() req: Request) {
    const id = this.requireText(body?.user_id);
    const pin = this.requireText(body?.pin);
    if (!getTenant()?.branchId) throw new UnauthorizedException(AuthController.NEEDS_DEVICE);
    const user = /^[0-9a-f-]{36}$/i.test(id) ? await this.usersService.findById(id) : null;
    const attempt = this.guardAttempt(req, user?.username ?? id);
    if (
      !user?.pin_hash ||
      AuthController.OWNER_ROLES.has(user.role) ||
      user.role === "super_admin" ||
      !(await this.usersService.verifyPin(user, pin))
    ) {
      attempt.failed();
      throw new UnauthorizedException(AuthController.WRONG);
    }
    attempt.passed();
    if (!user.is_active) throw new UnauthorizedException("This account is turned off. Ask your manager.");
    const { token, screen } = await this.signInFor(user);
    return {
      status: "success",
      message: "Signed in",
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        full_name: `${user.first_name || ""} ${user.last_name || ""}`.trim() || user.name,
        departments: sectionsFromMeta(user.meta),
        ...(screen ? { screen: true } : {}),
        history_lookback_days: await this.resolveLookback(user),
      },
      token,
      server_time: this.getServerTime(),
    };
  }

  @ApiOperation({ summary: "Authenticate staff by name and password" })
  @ApiBody({ type: StaffLoginRequestDto })
  @ApiOkResponse({ type: AuthUserResponseDto })
  @Post("staff-login")
  async staffLogin(@Body() body: StaffLoginRequestDto, @Req() req: Request) {
    const user = await this.staffSignIn(req, body?.name, body?.password, (u, password) =>
      this.usersService.verifyPassword(u, password),
    );
    // A sign-in token, so the web cashier's requests say who is at the till.
    const token = await this.authService.login(user, undefined, AuthController.STAFF_SESSION);
    return {
      status: "success",
      message: "Signed in",
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        full_name: `${user.first_name || ""} ${user.last_name || ""}`.trim(),
        // Departments a cashier is attached to (empty = sees all). Lets the web
        // cashier portal scope its queue and settle only its share.
        departments: sectionsFromMeta(user.meta),
        history_lookback_days: await this.resolveLookback(user),
      },
      token,
      server_time: this.getServerTime(),
    };
  }

  // Adding an account is staff management: the same permission as POST /users
  // (and never for floor roles). The role is limited to branch staff roles in
  // UsersService.register — owners and platform admins are not made here.
  @ApiOperation({ summary: "Register a new branch staff account" })
  @ApiBody({ type: RegisterUserRequestDto })
  @ApiOkResponse({ type: AuthUserResponseDto })
  @RequirePermission("staff")
  @Post("register")
  async register(@Body() body: RegisterUserRequestDto) {
    let user: Awaited<ReturnType<UsersService["register"]>>;
    try {
      user = await this.usersService.register(body ?? {});
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(error?.message || "Couldn't add the account. Please try again.");
    }
    return {
      status: "success",
      message: "Account added",
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        role_id: user.role_id,
        full_name: `${user.first_name || ""} ${user.last_name || ""}`.trim(),
      },
    };
  }

  @ApiOperation({ summary: "Get current server time" })
  @ApiOkResponse({
    schema: {
      type: "object",
      properties: {
        status: { type: "string" },
        server_time: { type: "string", format: "date-time" },
      },
    },
  })
  @Get("time")
  async getCurrentTime() {
    return {
      status: "success",
      server_time: this.getServerTime(),
    };
  }

  @ApiOperation({ summary: "Log out the current user" })
  @ApiOkResponse({ type: LogoutResponseDto })
  @Post("logout")
  async logout() {
    return { status: "success", message: "Signed out" };
  }

  @ApiOperation({ summary: "Get a user profile by ID" })
  @ApiParam({ name: "userId", required: true, description: "User ID" })
  @ApiOkResponse({ type: AuthProfileResponseDto })
  // Your own profile, or — with the staff permission — a colleague's.
  @RequirePermission("staff")
  @AllowSelf("userId")
  @Get("profile{/:userId}")
  async getProfile(@Param("userId") userId: string) {
    if (!userId) throw new UnauthorizedException("Please sign in again.");
    const user = await this.usersService.findById(userId);
    if (!user) throw new UnauthorizedException("We couldn't find that person.");
    return {
      status: "success",
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        role_id: user.role_id,
        full_name: `${user.first_name || ""} ${user.last_name || ""}`.trim(),
        first_name: user.first_name,
        last_name: user.last_name,
        phone: user.phone,
        created_at: user.created_at,
        is_active: user.is_active,
      },
    };
  }

  @ApiOperation({ summary: "Update a user profile by ID" })
  @ApiParam({ name: "userId", required: true, description: "User ID" })
  @ApiBody({ type: UpdateProfileRequestDto })
  @ApiOkResponse({ type: AuthUserResponseDto })
  @RequirePermission("staff")
  @AllowSelf("userId")
  @Put("profile/:userId")
  async updateProfile(
    @Param("userId") userId: string,
    @Body() body: UpdateProfileRequestDto,
  ) {
    let updated: Awaited<ReturnType<UsersService["updateProfile"]>>;
    try {
      // role_id is not part of a profile; only staff management changes it.
      const { role_id: _roleId, ...profile } = (body ?? {}) as Record<string, unknown>;
      updated = await this.usersService.updateProfile(userId, profile);
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(error?.message || "Couldn't save the profile. Please try again.");
    }
    return {
      status: "success",
      message: "Profile saved",
      user: {
        id: updated.id,
        username: updated.username,
        role: updated.role,
        role_id: updated.role_id,
        full_name:
          `${updated.first_name || ""} ${updated.last_name || ""}`.trim(),
        first_name: updated.first_name,
        last_name: updated.last_name,
        phone: updated.phone,
        updated_at: updated.updated_at,
        is_active: updated.is_active,
      },
    };
  }
}
