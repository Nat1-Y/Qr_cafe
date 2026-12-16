// A business's own sign-in page: https://<web>/<slug>, e.g. /fikre.
// It wears the business's logo and colours before anyone signs in, and only
// that business's people can sign in there (see app/[slug]).
//
// No imports: proxy.ts (edge) and lib/api.ts use this too.

/** Top-level addresses a business may not take. Keep in sync with backend/src/common/business-slug.ts. */
export const RESERVED_SLUGS = new Set([
  "api", "app", "admin", "brand", "branch", "branches", "c", "t", "pay", "cashier", "waiter",
  "dashboard", "login", "logout", "signin", "sign-in", "signup", "register", "enroll", "icons",
  "menu", "manifest", "manifest-webmanifest", "favicon", "favicon-ico", "sw", "sw-js", "robots",
  "sitemap", "static", "public", "assets", "images", "_next", "help", "support", "about",
  "settings", "platform", "nyt", "qr", "qrcafe", "www", "mail", "test", "health", "docs",
]);

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

/** Could this path segment be a business's sign-in page? */
export function isBusinessSlug(segment: string | null | undefined): segment is string {
  return !!segment && SLUG_PATTERN.test(segment) && !RESERVED_SLUGS.has(segment);
}

/** "Tomoca Bole!" → "tomoca-bole" (may be empty, e.g. an Amharic-only name). */
export function slugify(value: string): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 60)
    .replace(/-$/, "");
}

/** The web app's public address: NEXT_PUBLIC_GUEST_BASE_URL, else this page's own. */
export function webBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_GUEST_BASE_URL;
  if (configured) return configured.replace(/\/+$/, "");
  if (typeof window === "undefined") return "";
  return window.location.origin;
}

export function businessLinkUrl(slug: string): string {
  return `${webBaseUrl()}/${slug}`;
}

/**
 * Remembers which sign-in page this browser used (a cookie so the route guard
 * in proxy.ts can read it), so signing out or an expired session goes back
 * there instead of the platform's /login.
 */
export const SIGN_IN_COOKIE = "pa_signin";

/**
 * `page` is the sign-in page without its leading slash: "<slug>" (owners on
 * their business page), "<slug>/branch" (managers, F&B, finance on it),
 * "branch" (the plain staff sign-in), "branch/pin" (a person's own phone: PIN only), "admin" (platform admins), or null for /login.
 */
export function rememberSignInPage(page: string | null) {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? " Secure;" : "";
  document.cookie = page
    ? `${SIGN_IN_COOKIE}=${encodeURIComponent(page)}; path=/; max-age=${365 * 24 * 3600}; SameSite=Lax;${secure}`
    : `${SIGN_IN_COOKIE}=; path=/; max-age=0`;
}

/** Where to send someone to sign in again: the page they last used, else /login. */
export function signInPath(cookieValue?: string | null): string {
  let page = cookieValue;
  if (page === undefined && typeof document !== "undefined") {
    const m = document.cookie.match(new RegExp(`(?:^|; )${SIGN_IN_COOKIE}=([^;]+)`));
    page = m ? decodeURIComponent(m[1]) : null;
  }
  if (page === "branch") return "/branch";
  if (page === "branch/pin") return "/branch/pin";
  if (page === "admin") return "/admin";
  const [slug, rest, extra] = String(page ?? "").split("/");
  if (!isBusinessSlug(slug) || extra !== undefined) return "/login";
  if (rest === undefined) return `/${slug}`;
  return rest === "branch" ? `/${slug}/branch` : "/login";
}

/** "/fikre" or "/fikre/branch" → { slug: "fikre", staff: boolean }; anything else → null. */
export function businessPageOf(pathname: string): { slug: string; staff: boolean } | null {
  const m = /^\/([^/]+)(\/branch)?\/?$/.exec(pathname);
  if (!m || APP_ROOTS.has(m[1]) || !isBusinessSlug(m[1])) return null;
  return { slug: m[1], staff: !!m[2] };
}

/** The app's own top-level pages; never a business page even if the name were free. */
const APP_ROOTS = new Set(["admin", "dashboard", "login", "branch", "waiter", "cashier", "c", "t", "pay", "brand"]);
