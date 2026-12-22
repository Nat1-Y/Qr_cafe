import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Patch,
  Body,
  Param,
  Query,
  NotFoundException,
  BadRequestException,
  Headers,
  ForbiddenException,
  HttpException,
} from "@nestjs/common";
import {
  ApiBody,
  ApiOperation,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import { UsersService } from "./users.service";
import { DevicesService } from "../devices/devices.service";
import { storeIdsFromMeta } from "../../common/permissions/storekeeper";
import { storekeeperPagesFromMeta } from "../../common/permissions/role-rules";
import { isCashier, sectionsFromMeta } from "../../common/permissions/cashier-sections";
import {
  AllowSelf,
  RequirePermission,
  ForAnyStaff,
} from "../../common/permissions/require-permission.decorator";
import { getTenant } from "../../common/tenant/tenant-context";

// Password and PIN hashes leave the server for one reader only: the till app,
// which signs staff in while offline and so keeps its own copy. A signed-in
// person (dashboard, waiter phone, web cashier) never needs them.
function callerIsTill(): boolean {
  const t = getTenant();
  return !!t?.deviceId && !t.signedIn;
}

@ApiTags("users")
@RequirePermission("staff")
@Controller("users")
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly devicesService: DevicesService,
  ) {}

  // ─── List / Search ───────────────────────────────────────────────────────

  @ApiOperation({ summary: "Get all users, optionally filtered by role" })
  @ApiQuery({ name: "role", required: false })
  @ApiQuery({ name: "is_active", required: false })
  @Get()
  async getAll(
    @Headers("x-app-client") appClient: string,
    @Query("role") role?: string,
    @Query("is_active") isActive?: string,
  ) {
    if (appClient !== "tauri-pos-app") {
      throw new ForbiddenException("This only works in the Fikre Kunspagna till app.");
    }

    const params: { role?: string; is_active?: boolean } = {};
    if (role) params.role = role;
    if (isActive !== undefined) params.is_active = isActive !== "false";

    const userList = await this.usersService.findAll(params);
    const withHashes = callerIsTill();
    return {
      status: "success",
      data: {
        users: userList.map((u) => ({
          id: u.id,
          username: u.username,
          role: u.role,
          full_name: `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.name,
          first_name: u.first_name,
          last_name: u.last_name,
          phone: u.phone,
          is_active: u.is_active,
          // The till keeps a cashier to their sections itself, also offline.
          ...(isCashier(u.role) ? { cashier_departments: sectionsFromMeta(u.meta) } : {}),
          ...(withHashes ? { pin_hash: u.pin_hash, password_hash: u.password_hash } : {}),
          created_at: u.created_at,
          updated_at: u.updated_at,
        })),
      },
    };
  }

  @ApiOperation({ summary: "Get all users without sensitive auth data (Public)" })
  @ApiQuery({ name: "role", required: false })
  @ApiQuery({ name: "is_active", required: false })
  @ForAnyStaff()
  @Get("public")
  async getPublicUsers(
    @Query("role") role?: string,
    @Query("is_active") isActive?: string,
  ) {
    const params: { role?: string; is_active?: boolean } = {};
    if (role) params.role = role;
    if (isActive !== undefined) params.is_active = isActive !== "false";

    const userList = await this.usersService.findAll(params);
    return {
      status: "success",
      data: {
        users: userList.map((u) => ({
          id: u.id,
          username: u.username,
          role: u.role,
          full_name: `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.name,
          first_name: u.first_name,
          last_name: u.last_name,
          phone: u.phone,
          is_active: u.is_active,
          created_at: u.created_at,
          updated_at: u.updated_at,
        })),
      },
    };
  }

  // ─── Create ───────────────────────────────────────────────────────────────

  @ApiOperation({ summary: "Create a new user" })
  @Post()
  async create(@Body() body: any) {
    try {
      const user = await this.usersService.register(body);
      return {
        status: "success",
        message: "Account added",
        data: {
          user: {
            id: user.id,
            username: user.username,
            role: user.role,
            full_name: `${user.first_name || ""} ${user.last_name || ""}`.trim(),
            first_name: user.first_name,
            last_name: user.last_name,
            phone: user.phone,
            is_active: user.is_active,
            created_at: user.created_at,
            ...(callerIsTill()
              ? { password_hash: user.password_hash, pin_hash: user.pin_hash }
              : {}),
          },
        },
      };
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(error.message || "Couldn't add the account. Please try again.");
    }
  }

  // ─── Bulk Sync ────────────────────────────────────────────────────────────

  @ApiOperation({ summary: "Bulk sync users" })
  @Post("sync")
  async bulkSync(@Body() body: any) {
    const data = await this.usersService.syncBulk(body.users || []);
    return {
      status: "success",
      message: "Staff saved",
      data,
    };
  }

  @ApiOperation({ summary: "Get a user by ID" })
  @ApiParam({ name: "id" })
  @Get(":id")
  async getById(@Param("id") id: string) {
    const user = await this.usersService.findById(id);
    if (!user) throw new NotFoundException("We couldn't find that person.");
    return {
      status: "success",
      data: {
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
          full_name: `${user.first_name || ""} ${user.last_name || ""}`.trim(),
          first_name: user.first_name,
          last_name: user.last_name,
          phone: user.phone,
          is_active: user.is_active,
          cashier_departments: sectionsFromMeta(user.meta),
          store_location_ids: storeIdsFromMeta(user.meta),
          storekeeper_pages: storekeeperPagesFromMeta(user.meta),
          created_at: user.created_at,
          updated_at: user.updated_at,
        },
      },
    };
  }

  // ─── Update ───────────────────────────────────────────────────────────────

  @ApiOperation({ summary: "Update a user's profile" })
  @ApiParam({ name: "id" })
  @Put(":id")
  async update(@Param("id") id: string, @Body() body: any) {
    try {
      const updated = await this.usersService.updateProfile(id, body);
      return {
        status: "success",
        message: "Account saved",
        data: {
          user: {
            id: updated.id,
            username: updated.username,
            role: updated.role,
            full_name: `${updated.first_name || ""} ${updated.last_name || ""}`.trim(),
            first_name: updated.first_name,
            last_name: updated.last_name,
            phone: updated.phone,
            is_active: updated.is_active,
            updated_at: updated.updated_at,
          },
        },
      };
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(error.message || "Couldn't save the account. Please try again.");
    }
  }

  // ─── Delete ───────────────────────────────────────────────────────────────

  @ApiOperation({ summary: "Delete a user" })
  @ApiParam({ name: "id" })
  @Delete(":id")
  async delete(@Param("id") id: string) {
    try {
      await this.usersService.deleteUser(id);
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      throw new NotFoundException(error.message || "We couldn't find that person.");
    }
    return { status: "success", message: "Account deleted" };
  }

  // ─── Toggle active status ─────────────────────────────────────────────────

  @ApiOperation({ summary: "Toggle active/inactive status of a user" })
  @ApiParam({ name: "id" })
  @Patch(":id/toggle-status")
  async toggleStatus(@Param("id") id: string) {
    try {
      const result = await this.usersService.toggleStatus(id);
      return {
        status: "success",
        message: `Account turned ${result.is_active ? "on" : "off"}`,
        data: result,
      };
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      throw new NotFoundException(error.message || "We couldn't find that person.");
    }
  }

  // ─── Change password ──────────────────────────────────────────────────────

  // Needs the current password, so people may always change their own.
  @ApiOperation({ summary: "Change a user's password" })
  @ApiParam({ name: "id" })
  @AllowSelf("id")
  @Post(":id/change-password")
  async changePassword(@Param("id") id: string, @Body() body: any) {
    const { current_password, new_password } = body;
    if (!current_password || !new_password) {
      throw new BadRequestException("Enter your current password and a new password.");
    }
    try {
      await this.usersService.changePassword(id, current_password, new_password);
      return { status: "success", message: "Password changed" };
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(error.message || "Couldn't change the password. Please try again.");
    }
  }

  // ─── Reset credentials (owner/admin) ──────────────────────────────────────

  @ApiOperation({
    summary: "Reset a staff member's password or PIN (no current secret required)",
  })
  @ApiParam({ name: "id" })
  @Post(":id/reset-password")
  async resetPassword(@Param("id") id: string, @Body() body: any) {
    const { password, pin } = body || {};
    if (!password && !pin) {
      throw new BadRequestException("Enter a password or a PIN.");
    }
    try {
      await this.usersService.resetCredentials(id, { password, pin });
      return { status: "success", message: "Sign-in details changed" };
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(error.message || "Couldn't change the sign-in details. Please try again.");
    }
  }

  // ─── Sign-in QR code ─────────────────────────────────────────────────────

  @ApiOperation({
    summary: "Make a one-time QR code that sets up a person's phone; they then type only their PIN",
  })
  @ApiParam({ name: "id" })
  @Post(":id/sign-in-code")
  async signInCode(@Param("id") id: string) {
    const { app, ...person } = await this.usersService.personForSignInCode(id);
    return { status: "success", data: { ...(await this.devicesService.createPersonCode(person)), app } };
  }

  // ─── Change role (owner/admin) ────────────────────────────────────────────

  @ApiOperation({ summary: "Change a staff member's role" })
  @ApiParam({ name: "id" })
  @Patch(":id/role")
  async changeRole(@Param("id") id: string, @Body() body: any) {
    const role = body?.role;
    if (!role) throw new BadRequestException("Choose a role.");
    try {
      const updated = await this.usersService.changeRole(id, role);
      return {
        status: "success",
        message: "Role changed",
        data: { user: { id: updated.id, role: updated.role } },
      };
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(error.message || "Couldn't change the role. Please try again.");
    }
  }

  // ─── Change PIN ───────────────────────────────────────────────────────────

  // Needs the current PIN, so people may always change their own.
  @ApiOperation({ summary: "Change a user's 4-digit login PIN" })
  @ApiParam({ name: "id" })
  @AllowSelf("id")
  @Post(":id/change-pin")
  async changePin(@Param("id") id: string, @Body() body: any) {
    const { current_pin, new_pin } = body;
    if (!current_pin || !new_pin) {
      throw new BadRequestException("Enter your current PIN and a new PIN.");
    }
    if (!/^\d{4}$/.test(new_pin)) {
      throw new BadRequestException("PIN must be 4 numbers.");
    }
    try {
      await this.usersService.changePin(id, current_pin, new_pin);
      return { status: "success", message: "PIN changed" };
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(error.message || "Couldn't change the PIN. Please try again.");
    }
  }

  // ─── Storekeeper stores ──────────────────────────────────────────────────

  @ApiOperation({ summary: "Set the stores a storekeeper works in" })
  @ApiParam({ name: "id" })
  @Put(":id/stores")
  async setStores(@Param("id") id: string, @Body() body: any) {
    const ids = Array.isArray(body?.store_location_ids) ? body.store_location_ids : [];
    const result = await this.usersService.setStoreLocations(id, ids);
    if (!result) throw new NotFoundException("We couldn't find that person.");
    return { status: "success", message: "Stores saved", data: result };
  }

  @ApiOperation({ summary: "Set which pages a storekeeper has" })
  @ApiParam({ name: "id" })
  @Put(":id/storekeeper-pages")
  async setStorekeeperPages(@Param("id") id: string, @Body() body: any) {
    const result = await this.usersService.setStorekeeperPages(id, body?.pages);
    if (!result) throw new NotFoundException("We couldn't find that person.");
    return { status: "success", message: "Pages saved", data: result };
  }

  // ─── Cashier department assignment ────────────────────────────────────────

  @ApiOperation({
    summary: "Set the departments a cashier is attached to (split-payment scope)",
  })
  @ApiParam({ name: "id" })
  @Put(":id/cashier-departments")
  async setCashierDepartments(@Param("id") id: string, @Body() body: any) {
    const departments = Array.isArray(body?.departments) ? body.departments : [];
    const result = await this.usersService.setCashierDepartments(id, departments);
    if (!result) throw new NotFoundException("We couldn't find that person.");
    return {
      status: "success",
      message: "Sections saved",
      data: result,
    };
  }
}
