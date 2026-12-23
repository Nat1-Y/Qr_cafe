import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SIGN_IN_COOKIE, signInPath } from "./lib/business-link";
import { hasFixedPages, ownFirstPage, roleMayOpen } from "./lib/role-pages";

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

// Reads the pa_token JWT payload without verifying the signature — the backend
// remains the real authority; here we only need it to pick a redirect target.
// Edge-runtime safe (no Buffer): base64url-decode the middle segment with atob.
function readToken(token?: string): { role?: string; exp?: number; screen?: boolean } | null {
  if (!token) return null;
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), "=");
    return JSON.parse(atob(padded)) ?? null;
  } catch {
    return null;
  }
}

// Each role goes straight to its own page. Roles without one go to Orders,
// where the page guard checks their permissions before showing anything.
// Kitchen/bar staff on an order tablet (the sign-in says so) go to the tablet.
const firstPageFor = (role?: string | null, screen?: boolean) =>
  screen ? "/kitchen" : (ownFirstPage(role) ?? "/dashboard/orders");
// (a Tablet person always gets /kitchen: ownFirstPage says so, and roleMayOpen
// gives them no dashboard page at all)

export function proxy(req: NextRequest) {
  const savedToken = req.cookies.get("pa_token")?.value;
  const session = readToken(savedToken);
  // The cookie outlives the sign-in inside it. A sign-in that has run out
  // counts as signed out here, so nobody sees a page that then jumps away.
  const ranOut = typeof session?.exp === "number" && session.exp * 1000 <= Date.now();
  const paToken = ranOut ? undefined : savedToken;
  const role = session?.role ?? null;
  const screen = session?.screen === true;
  const wpToken = req.cookies.get("wp_token")?.value;
  const { pathname } = req.nextUrl;

  const redirectTo = (path: string) => {
    const url = req.nextUrl.clone();
    url.pathname = path;
    const res = NextResponse.redirect(url);
    if (ranOut) res.cookies.delete("pa_token");
    return res;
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

  // The order tablet needs a sign-in too.
  if (pathname === "/kitchen" && !paToken) {
    return redirectTo(signInPath(req.cookies.get(SIGN_IN_COOKIE)?.value ?? null));
  }
  // Someone with their own pages (a storekeeper, for example, on a tablet that
  // also has the order tablet app) goes to their own pages, never an empty
  // "not set up" order tablet.
  if (pathname === "/kitchen" && !screen && hasFixedPages(role)) {
    return redirectTo(firstPageFor(role, screen));
  }

  // Platform admin / owner guard.
  // (to the sign-in page this browser last used: a business's own, or /login)
  if (pathname.startsWith("/dashboard") && !paToken) {
    return redirectTo(signInPath(req.cookies.get(SIGN_IN_COOKIE)?.value ?? null));
  }

  // Staff never get an owner's page, not even for a moment, and storekeepers
  // and purchasers only their own few pages.
  if (pathname.startsWith("/dashboard") && !roleMayOpen(role, pathname)) {
    return redirectTo(firstPageFor(role, screen));
  }

  if ((pathname === "/login" || pathname === "/admin" || pathname === "/") && paToken) {
    // Each person to their own first page, not one page for everybody.
    return redirectTo(firstPageFor(role, screen));
  }

  // Signed-in staff who open the branch sign-in again go straight to their page.
  if (pathname === "/branch" && paToken) {
    return redirectTo(firstPageFor(role, screen));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/dashboard/:path*", "/login", "/admin", "/branch", "/kitchen"],
};
