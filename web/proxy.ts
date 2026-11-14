import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SIGN_IN_COOKIE, signInPath } from "./lib/business-link";

// Next.js "proxy" (formerly middleware — renamed in Next 16) guards both
// portals, each by its own session cookie:
//   - platform admins (/admin), owners (/login, /<slug>) → pa_token → /dashboard
//   - café waiters             → wp_token → /waiter
//
// The important bit for mobile: a waiter who opens a fresh tab lands on "/",
// which redirects toward the platform dashboard. Without the wp_token check
// below they'd be bounced to the owner login and rejected with "this portal is
// for platform admins and business owners". Instead we send a signed-in waiter
// straight back to their own portal so their session "persists" across tabs.

// Reads `role` out of the pa_token JWT payload without verifying the signature —
// the backend remains the real authority; here we only need the role to pick a
// redirect target. Edge-runtime safe (no Buffer): base64url-decode the middle
// segment with atob.
function roleFromToken(token?: string): string | null {
  if (!token) return null;
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), "=");
    return JSON.parse(atob(padded))?.role ?? null;
  } catch {
    return null;
  }
}

// Mirrors ALL_ACCESS_ROLES in lib/permissions.ts (duplicated rather than
// imported so this edge-runtime file stays self-contained/dependency-free).
// Only these roles ever see the revenue dashboard at /dashboard/home; every
// other signed-in role is sent to /dashboard/orders instead, and the
// client-side PermissionGate refines that further via landingRoute() once the
// permission matrix has loaded.
const OWNER_TIER_ROLES = new Set(["super_admin", "owner", "business_admin"]);

function operatorLandingFor(role: string | null): string {
  return role && OWNER_TIER_ROLES.has(role) ? "/dashboard/home" : "/dashboard/orders";
}

export function proxy(req: NextRequest) {
  const paToken = req.cookies.get("pa_token")?.value;
  const wpToken = req.cookies.get("wp_token")?.value;
  const { pathname } = req.nextUrl;

  const redirectTo = (path: string) => {
    const url = req.nextUrl.clone();
    url.pathname = path;
    return NextResponse.redirect(url);
  };

  // A signed-in waiter should never see the platform login/dashboard. Send them
  // home; the waiter layout re-checks device enrollment + session from there.
  if (
    !paToken &&
    wpToken &&
    (pathname === "/" ||
      pathname === "/login" ||
      pathname === "/admin" ||
      pathname === "/branch" ||
      pathname.startsWith("/dashboard"))
  ) {
    return redirectTo("/waiter");
  }

  // Platform admin / owner guard.
  // (to the sign-in page this browser last used: a business's own, or /login)
  if (pathname.startsWith("/dashboard") && !paToken) {
    return redirectTo(signInPath(req.cookies.get(SIGN_IN_COOKIE)?.value ?? null));
  }

  if ((pathname === "/login" || pathname === "/admin" || pathname === "/") && paToken) {
    // Send each user to THEIR landing, not a blanket /dashboard/overview.
    // /dashboard/overview is platform-only (it calls /platform/overview), so
    // forcing an owner/operator there — exactly what a mobile cold-resume hitting
    // "/" did — produced a 403 "Platform administrator access required". Only
    // super admins get the platform overview; everyone else lands on the
    // always-allowed /dashboard/home and the client gate fine-tunes from there.
    const role = roleFromToken(paToken);
    return redirectTo(
      role === "super_admin" ? "/dashboard/overview" : operatorLandingFor(role),
    );
  }

  // A signed-in operator who revisits the branch login goes straight to their
  // dashboard (branch admins land on /home; the page itself sends F&B managers
  // to /fb on fresh login).
  if (pathname === "/branch" && paToken) {
    return redirectTo(operatorLandingFor(roleFromToken(paToken)));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/dashboard/:path*", "/login", "/admin", "/branch"],
};
