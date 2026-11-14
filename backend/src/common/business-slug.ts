import { BadRequestException } from "@nestjs/common";

// A business's short name is also its own sign-in address on the web app:
// https://<web>/<slug> (web/app/[slug]). It must look like a path segment and
// must never hide one of the app's own pages.

/** Top-level web addresses a business may not take. Keep in sync with web/lib/business-link.ts. */
export const RESERVED_SLUGS = new Set([
  "api", "app", "admin", "brand", "branch", "branches", "c", "t", "pay", "cashier", "waiter",
  "dashboard", "login", "logout", "signin", "sign-in", "signup", "register", "enroll", "icons",
  "menu", "manifest", "manifest-webmanifest", "favicon", "favicon-ico", "sw", "sw-js", "robots",
  "sitemap", "static", "public", "assets", "images", "_next", "help", "support", "about",
  "settings", "platform", "nyt", "qr", "qrcafe", "www", "mail", "test", "health", "docs",
]);

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

/** "Tomoca Bole!" → "tomoca-bole". May be empty (e.g. an Amharic-only name). */
export function slugify(value: string): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 60)
    .replace(/-$/, "");
}

/** A short name someone typed: tidied, then checked. Throws a plain-language 400. */
export function parseBusinessSlug(input: unknown): string {
  const slug = slugify(typeof input === "string" ? input : "");
  if (!slug || !SLUG_PATTERN.test(slug)) {
    throw new BadRequestException("Use letters, numbers and dashes for the short name, like tomoca-bole.");
  }
  if (RESERVED_SLUGS.has(slug)) {
    throw new BadRequestException(`"${slug}" is already used by the system. Pick another short name.`);
  }
  return slug;
}
