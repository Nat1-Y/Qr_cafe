import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { getTenant } from "../tenant/tenant-context";
import { RolePermissionsService } from "../../modules/role-permissions/role-permissions.service";
import { Action, isAllAccessRole } from "./permissions.constants";
import { ALLOW_SELF_PARAM, ALSO_READ_WITH, FOR_ANY_STAFF, PERMISSION_RESOURCE } from "./require-permission.decorator";
import { MANAGER_ONLY_RESOURCES, isFloorRole } from "./roles";

function methodToAction(method: string): Action {
  switch (method.toUpperCase()) {
    case "POST":
      return "write";
    case "PUT":
    case "PATCH":
      return "update";
    case "DELETE":
      return "delete";
    default:
      return "read";
  }
}

// Global, opt-in guard. Routes without @RequirePermission pass through untouched.
// The desktop POS (a "pos" device) sends no sign-in token, so its tenant context
// has no role and it is exempt; phones and browsers ("web" devices) are refused
// by the tenant middleware unless someone is signed in, so they always have a
// role here. Owners/platform admins and all-access roles bypass. Everyone else
// is checked against their role's matrix for the resource + derived action —
// after two rules no matrix can change: people may manage their own account,
// and floor staff never manage accounts, roles or devices.
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly service: RolePermissionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const resource = this.reflector.getAllAndOverride<string>(PERMISSION_RESOURCE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!resource) return true; // not a guarded route

    const t = getTenant();
    const role = t?.role;
    if (!role) return true; // the till app — exempt
    if (t?.scope === "platform" || t?.scope === "owner" || isAllAccessRole(role)) {
      return true;
    }

    // Everyday reads every staff member needs (see ForAnyStaff).
    if (this.reflector.get<boolean>(FOR_ANY_STAFF, context.getHandler())) return true;

    const req = context.switchToHttp().getRequest();
    const selfParam = this.reflector.get<string>(ALLOW_SELF_PARAM, context.getHandler());
    if (selfParam && t?.userId && req.params?.[selfParam] === t.userId) return true;

    const action = methodToAction(req.method);
    if (action !== "read" && MANAGER_ONLY_RESOURCES.has(resource) && isFloorRole(role)) {
      throw new ForbiddenException("Your role can't do this. Ask your manager.");
    }
    const matrix = await this.service.getEffective(role);
    let allowed = matrix[resource]?.[action] ?? true;
    if (!allowed && action === "read") {
      // A list another switch also opens (see AlsoReadWith).
      const also = this.reflector.get<string>(ALSO_READ_WITH, context.getHandler());
      if (also && matrix[also]?.read === true) allowed = true;
    }
    if (!allowed) {
      throw new ForbiddenException(
        `Your role can't do this (${action} ${resource}). Ask your manager.`,
      );
    }
    return true;
  }
}
