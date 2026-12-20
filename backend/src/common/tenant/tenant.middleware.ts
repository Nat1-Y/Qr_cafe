import {
  Injectable,
  NestMiddleware,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { DevicesService } from "../../modules/devices/devices.service";
import { BranchesService } from "../../modules/branches/branches.service";
import {
  ANONYMOUS_TENANT,
  DEFAULT_BRANCH_ID,
  DEFAULT_BUSINESS_ID,
  PUBLIC_TENANT,
  runWithTenant,
  TenantContext,
  TenantScope,
} from "./tenant-context";
import { isPublicPath } from "./public-path";

// Routes that legitimately run before a device is paired or a user signs in.
const ANONYMOUS_ROUTES = [
  /^\/api\/?$/,
  /^\/api\/health(\/|$)/,
  /^\/api\/docs(\/|-json|$)/,
  /^\/api\/auth\/(login|admin\/login|pin-login|person-login|staff-login|time|logout)\/?$/,
  /^\/api\/devices\/(enroll|person-code)\/?$/,
];

function isAnonymousRoute(req: { originalUrl?: string; url?: string; method?: string }): boolean {
  if (req.method === "OPTIONS") return true;
  const path = String(req.originalUrl ?? req.url ?? "").split("?")[0];
  return ANONYMOUS_ROUTES.some((re) => re.test(path));
}

// What a paired phone or browser may read BEFORE anyone signs in: only what
// its sign-in screen shows (who works here, the business's look, and the
// waiter screen's stock hints). Names only — never hashes, never writes.
const SIGN_IN_SCREEN_ROUTES = [
  /^\/api\/users\/public\/?$/,
  /^\/api\/branding\/?$/,
  /^\/api\/inventory\/waiter-visible\/?$/,
];

function isSignInScreenRead(req: { originalUrl?: string; url?: string; method?: string }): boolean {
  if (req.method !== "GET") return false;
  const path = String(req.originalUrl ?? req.url ?? "").split("?")[0];
  return SIGN_IN_SCREEN_ROUTES.some((re) => re.test(path));
}

const SIGNED_OUT = "You were signed out. Please sign in again.";

interface BearerClaims {
  sub: string | null;
  username: string | null;
  role: string | null;
  businessId: string | null;
  branchId: string | null;
  scope: TenantScope;
  /** Set on a waiter's long sign-in: the only device it works on. */
  deviceId: string | null;
}

// Resolves the tenant for every request and runs the handler inside an
// AsyncLocalStorage scope so singleton services can read it via getTenant().
//
// A branch is only ever taken from something the server issued:
//   1. A device token (x-device-token) — pins the request to the device's branch.
//   2. A verified sign-in token (JWT) — authoritative tenant + scope.
// Sign-in, pairing and health requests with neither run with no tenant at all.
// A branch id typed into a header is never trusted on its own.
@Injectable()
export class TenantMiddleware implements NestMiddleware {
  constructor(
    private readonly jwt: JwtService,
    private readonly devices: DevicesService,
    private readonly branches: BranchesService,
  ) {}

  async use(req: any, _res: any, next: () => void) {
    // Guest QR endpoints never take a tenant from headers, JWTs or the default
    // branch — only from the table token, resolved by the customer module. A
    // stale staff cookie/Bearer on the same browser must not 401 a guest either.
    if (isPublicPath(req)) {
      runWithTenant(PUBLIC_TENANT, () => next());
      return;
    }
    const ctx = await this.resolve(req);
    runWithTenant(ctx, () => next());
  }

  private async resolve(req: any): Promise<TenantContext> {
    const anonymous = isAnonymousRoute(req);
    const deviceToken = req.headers["x-device-token"] as string | undefined;
    const device = deviceToken ? await this.devices.resolveToken(deviceToken) : null;
    const bearer = this.readBearer(req);

    // A waiter's sign-in lasts very long, so it is checked every time: only on
    // the phone it was made on, and only while the waiter is turned on.
    if (bearer.claims?.deviceId && !(await this.longSignInHolds(bearer.claims, device))) {
      if (!anonymous && !isSignInScreenRead(req)) throw new UnauthorizedException(SIGNED_OUT);
      bearer.claims = null;
    }

    if (device) {
      // Record the check-in (last_seen_at + reported app version) for the
      // platform device monitor. Fire-and-forget + throttled, so it never adds
      // latency to the request.
      void this.devices.recordHeartbeat(
        deviceToken as string,
        req.headers["x-app-version"] as string | undefined,
      );

      // An owner or platform admin is the owner on ANY phone or computer, also
      // one that was set up for waiters or cashiers: the device must not turn
      // them into branch staff or hold them to its branch. This opens nothing
      // new, since the same sign-in works with no device token at all. (Not on
      // the sign-in routes: there the device still says which branch it is.)
      if (!anonymous && bearer.claims && bearer.claims.scope !== "branch") {
        return this.signedInContext(req, bearer.claims, device);
      }

      // The device token pins the branch; a sign-in token says WHO is using
      // the device. It must be for this same branch: a token from somewhere
      // else is refused, so a role earned in one branch can't be carried into
      // another.
      let claims = bearer.claims;
      if (claims && !this.claimsFitDevice(claims, device)) {
        if (!anonymous) throw new UnauthorizedException(SIGNED_OUT);
        claims = null;
      }

      // A phone or browser ("web") is not trusted on its token alone: that
      // token sits in the browser where anyone holding the phone can copy it.
      // It must also carry a signed-in person. Only the till app ("pos"),
      // which works offline and has no sign-in token, runs on the device token.
      if (!claims && device.kind !== "pos" && !anonymous && !isSignInScreenRead(req)) {
        throw new UnauthorizedException(SIGNED_OUT);
      }

      return {
        businessId: device.businessId,
        branchId: device.branchId,
        scope: "branch",
        // A signed-in person is who they signed in as. Only the till app,
        // which has no token, may say who is at the till with x-user-id.
        userId: claims ? claims.sub : (req.headers["x-user-id"] as string) || null,
        username: claims?.username ?? null,
        role: claims?.role ?? null,
        deviceId: device.deviceId,
        signedIn: !!claims,
      };
    }

    if (bearer.present) {
      const claims = bearer.claims;
      if (!claims) {
        // A token was presented but is invalid/expired. Don't silently degrade:
        // reject with 401 so the web client can clear the stale cookie and
        // send the person to sign in. Sign-in routes themselves still work, so
        // a stale cookie never blocks signing in again.
        if (anonymous) return ANONYMOUS_TENANT;
        throw new UnauthorizedException(SIGNED_OUT);
      }
      return this.signedInContext(req, claims, null);
    }

    // No device token and no sign-in token.
    // LEGACY_UNAUTHENTICATED_TENANT=true restores the old behaviour (trust the
    // x-branch-id header, else the default branch) as an emergency rollback.
    if (process.env.LEGACY_UNAUTHENTICATED_TENANT === "true") {
      const headerBranch = req.headers["x-branch-id"] as string | undefined;
      const headerBusiness = req.headers["x-business-id"] as string | undefined;
      return {
        businessId: headerBusiness || DEFAULT_BUSINESS_ID,
        branchId: headerBranch || DEFAULT_BRANCH_ID,
        scope: "branch",
        userId: (req.headers["x-user-id"] as string) || null,
      };
    }

    // Only sign-in / pairing / health may run like this, and they run with no
    // branch: owner sign-in needs none, and staff sign-in asks for a paired
    // device. Everything else is refused.
    if (!anonymous) {
      throw new UnauthorizedException("Sign in, or set up this device for your branch first.");
    }
    return ANONYMOUS_TENANT;
  }

  /** Who a sign-in token says this is, and the branch they are working on. */
  private async signedInContext(
    req: any,
    claims: BearerClaims,
    /** The paired device the request came from, if any. */
    device: { deviceId: string; businessId: string; branchId: string } | null,
  ): Promise<TenantContext> {
    const ctx: TenantContext = {
      businessId: claims.businessId,
      branchId: claims.branchId,
      scope: claims.scope,
      userId: claims.sub,
      username: claims.username,
      role: claims.role,
      deviceId: device?.deviceId ?? null,
      signedIn: true,
    };

    // Owners/platform admins aren't pinned to a branch — they pick one via
    // the branch switcher (x-branch-id). Validate it before honoring it.
    const selected = req.headers["x-branch-id"] as string | undefined;
    if (selected && ctx.scope === "platform") {
      ctx.branchId = selected;
      const selBusiness = req.headers["x-business-id"] as string | undefined;
      if (selBusiness) ctx.businessId = selBusiness;
    } else if (selected && ctx.scope === "owner" && ctx.businessId) {
      if (await this.branches.belongsToBusiness(selected, ctx.businessId)) {
        ctx.branchId = selected;
      }
    }

    // Owner hasn't picked a branch yet (fresh login, before the switcher
    // sets x-branch-id) — use the branch this device is set up for, else
    // their first branch, so branch-scoped reads/writes don't crash. The
    // switcher reconciles the selection.
    if (!ctx.branchId && ctx.scope === "owner" && ctx.businessId) {
      ctx.branchId =
        device?.businessId === ctx.businessId
          ? device.branchId
          : await this.branches.firstBranchId(ctx.businessId);
    }
    return ctx;
  }

  private async longSignInHolds(
    claims: BearerClaims,
    device: { deviceId: string } | null,
  ): Promise<boolean> {
    if (!claims.sub || !device || device.deviceId !== claims.deviceId) return false;
    return this.devices.staffStillOn(claims.sub, claims.role, claims.branchId);
  }

  /** May this signed-in person use this device? */
  private claimsFitDevice(
    claims: BearerClaims,
    device: { businessId: string; branchId: string },
  ): boolean {
    if (claims.scope === "platform") return true;
    if (claims.businessId !== device.businessId) return false;
    if (claims.scope === "owner") return true;
    // Branch staff: their own branch only. (F&B managers and the like carry
    // their branch in the token, so this holds for them too.)
    return !claims.branchId || claims.branchId === device.branchId;
  }

  /** The Bearer token on the request: was one sent, and what does it say? */
  private readBearer(req: any): { present: boolean; claims: BearerClaims | null } {
    const auth: string | undefined = req.headers["authorization"];
    if (!auth?.startsWith("Bearer ")) return { present: false, claims: null };
    try {
      const p: any = this.jwt.verify(auth.slice(7));
      const scope: TenantScope =
        p.scope === "platform" || p.scope === "owner" ? p.scope : "branch";
      return {
        present: true,
        claims: {
          sub: p.sub ?? null,
          username: p.username ?? null,
          role: p.role ?? null,
          businessId: p.business_id ?? null,
          branchId: p.branch_id ?? null,
          scope,
          deviceId: p.device_id ?? null,
        },
      };
    } catch {
      return { present: true, claims: null };
    }
  }
}
