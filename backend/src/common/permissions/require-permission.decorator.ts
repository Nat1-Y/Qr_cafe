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

export const ALSO_READ_WITH = "permission_also_read_with";

// Mark a list (GET) as also open to people with another switch on. The Items
// sold page is built from the orders, payments and menu lists: with only
// "Items sold" on, those lists must still answer, or the page stays empty.
// Reading only; adding, changing and removing still need the main switch.
export const AlsoReadWith = (resource: Resource) => SetMetadata(ALSO_READ_WITH, resource);

export const FOR_ANY_STAFF = "permission_for_any_staff";

// Mark a handler as part of everyday work for every signed-in person of the
// business, whatever their role switches say: the waiter's phone must read
// "is a table required?" even though waiters can never see the Settings. Use
// it only for small reads (and checks) that show no money and change nothing.
export const ForAnyStaff = () => SetMetadata(FOR_ANY_STAFF, true);
