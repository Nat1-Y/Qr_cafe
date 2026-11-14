import {
  Controller,
  Post,
  Body,
  UnauthorizedException,
  Get,
  Param,
  Put,
} from "@nestjs/common";
import {
  ApiBody,
  ApiOperation,
  ApiOkResponse,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import { AuthService } from "./auth.service";
import { UsersService } from "../users/users.service";
import { SettingsService } from "../settings/settings.service";
import { BrandingService } from "../branding/branding.service";
import {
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
  ) {}

  private getServerTime() {
    return new Date().toISOString();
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
  async login(@Body() body: LoginRequestDto) {
    const { username, password } = body;
    // On a business's own sign-in page only that business's people get in.
    let onlyBusinessId: string | undefined;
    if (body.business_slug !== undefined && body.business_slug !== null && body.business_slug !== "") {
      const page = await this.branding.bySlug(String(body.business_slug));
      if (!page) throw new UnauthorizedException("This sign-in page doesn't exist any more. Ask for your new link.");
      onlyBusinessId = page.business.id;
    }
    // The password picks the account: one username can belong to several
    // cross-branch accounts (e.g. the super admin and a business's owner).
    const user = await this.usersService.authenticate(username, password, onlyBusinessId);
    if (!user) throw new UnauthorizedException("Wrong username, password or PIN.");
    if (!user.is_active)
      throw new UnauthorizedException("This account is turned off. Ask your manager.");
    const token = await this.authService.login(user);
    return {
      status: "success",
      message: "Signed in",
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        full_name: `${user.first_name || ""} ${user.last_name || ""}`.trim(),
        history_lookback_days: await this.resolveLookback(user),
      },
      token,
      server_time: this.getServerTime(),
    };
  }

  @ApiOperation({ summary: "Authenticate a user with PIN and display name" })
  @ApiBody({ type: PinLoginRequestDto })
  @ApiOkResponse({ type: AuthUserResponseDto })
  @Post("pin-login")
  async pinLogin(@Body() body: PinLoginRequestDto) {
    const { name, pin } = body;
    const user = await this.usersService.findByName(name);
    if (!user) throw new UnauthorizedException("Wrong username, password or PIN.");
    if (!user.is_active)
      throw new UnauthorizedException("This account is turned off. Ask your manager.");
    const ok = await this.usersService.verifyPin(user, pin);
    if (!ok) throw new UnauthorizedException("Wrong username, password or PIN.");
    const token = await this.authService.login(user);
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
        departments: Array.isArray((user.meta as any)?.cashier_departments)
          ? (user.meta as any).cashier_departments
          : [],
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
  async staffLogin(@Body() body: StaffLoginRequestDto) {
    const { name, password } = body;
    const user = await this.usersService.findByName(name);
    if (!user) throw new UnauthorizedException("Wrong username, password or PIN.");
    if (!user.is_active)
      throw new UnauthorizedException("This account is turned off. Ask your manager.");
    const ok = await this.usersService.verifyPassword(user, password);
    if (!ok) throw new UnauthorizedException("Wrong username, password or PIN.");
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
        departments: Array.isArray((user.meta as any)?.cashier_departments)
          ? (user.meta as any).cashier_departments
          : [],
        history_lookback_days: await this.resolveLookback(user),
      },
      server_time: this.getServerTime(),
    };
  }

  @ApiOperation({ summary: "Register a new user" })
  @ApiBody({ type: RegisterUserRequestDto })
  @ApiOkResponse({ type: AuthUserResponseDto })
  @Post("register")
  async register(@Body() body: RegisterUserRequestDto) {
    const user = await this.usersService.register(body);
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
  @Get("profile/:userId?")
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
  @Put("profile/:userId")
  async updateProfile(
    @Param("userId") userId: string,
    @Body() body: UpdateProfileRequestDto,
  ) {
    const updated = await this.usersService.updateProfile(userId, body);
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
