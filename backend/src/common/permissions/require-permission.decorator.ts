import { SetMetadata } from "@nestjs/common";
import { Resource } from "./permissions.constants";

export const PERMISSION_RESOURCE = "permission_resource";

// Mark a controller (or handler) as guarded by the permission matrix for the
// given resource. The action is derived from the HTTP verb by PermissionsGuard
// (GET→read, POST→write, PUT/PATCH→update, DELETE→delete).
export const RequirePermission = (resource: Resource) =>
  SetMetadata(PERMISSION_RESOURCE, resource);

export const ALLOW_SELF_PARAM = "permission_allow_self_param";

// Mark a handler as something people may always do to their OWN account
// (change their PIN, edit their profile): when the route parameter named here
// is the signed-in person's own id, the permission grid is not consulted.
// Anyone else's account still needs the resource permission.
export const AllowSelf = (param = "id") => SetMetadata(ALLOW_SELF_PARAM, param);
