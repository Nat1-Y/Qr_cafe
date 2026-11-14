// Which brand a staff screen wears.
//
// Before signing in (and for platform admins) it's the platform's own look
// (lib/brand.ts). Once a business's people sign in, or on a device set up for
// one of its branches, the screens take that business's logo and colour.
//
// The look is cached per portal so a reload paints in the right colours
// straight away (see BRAND_BOOT_SCRIPT), then refreshed from the API.

import { API_BASE } from "@/lib/api";
import { brandCss, normalizeHex } from "@/lib/brand-theme";
import { businessPageOf } from "@/lib/business-link";

export type BrandZone = "dashboard" | "waiter" | "cashier";

export interface TenantBrand {
  businessId: string;
  name: string;
  /** Short name = the business's own sign-in page (/<slug>). */
  slug?: string | null;
  color: string | null;
  logoSrc: string | null;
}

interface Cached extends TenantBrand {
  css: string;
}

export const brandCacheKey = (zone: BrandZone) => `pa_brand_${zone}`;
const KEY = brandCacheKey;

/** Fired whenever a cached look is written or cleared (the provider re-reads it). */
export const BRAND_CACHE_CHANGED = "tenant-brand-cache";

/** The app's own one-segment pages; any other single segment is a business sign-in page. */
const APP_ROOTS = "dashboard|login|branch|waiter|cashier|c|t|pay|brand";

/**
 * Pages that never take the cached business look: guest pages and business
 * sign-in pages (/<slug>) theme themselves; /login is the platform's front door.
 */
export function zoneFor(pathname: string): BrandZone | null {
  if (/^\/(c|t|pay)(\/|$)/.test(pathname)) return null;
  if (pathname === "/" || pathname === "/login") return null;
  if (businessPageOf(pathname)) return null;
  if (pathname.startsWith("/waiter")) return "waiter";
  if (pathname.startsWith("/cashier")) return "cashier";
  return "dashboard";
}

/** Where a business logo is shown from (same-origin relay, see app/brand/[businessId]/logo). */
export function brandLogoSrc(businessId: string, version: string | null | undefined): string | null {
  return version ? `/brand/${businessId}/logo?v=${encodeURIComponent(version)}` : null;
}

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

function readDevice(key: string): string | null {
  try {
    return JSON.parse(localStorage.getItem(key) || "null")?.token ?? null;
  } catch {
    return null;
  }
}

/** The credentials each portal signs its requests with. */
function credentials(zone: BrandZone): { bearer: string | null; device: string | null } {
  if (zone === "waiter") return { bearer: readCookie("wp_token"), device: readDevice("wp_device") };
  if (zone === "cashier") return { bearer: null, device: readDevice("cp_device") };
  return { bearer: readCookie("pa_token"), device: readDevice("pa_device") };
}

/** The raw cached look for a portal (a string, so it can be compared cheaply). */
export function readCachedBrandRaw(zone: BrandZone | null): string | null {
  if (!zone) return null;
  try {
    return localStorage.getItem(KEY(zone));
  } catch {
    return null;
  }
}

export function parseCachedBrand(raw: string | null): TenantBrand | null {
  try {
    const c = JSON.parse(raw || "null") as Cached | null;
    return c?.businessId ? { businessId: c.businessId, name: c.name, slug: c.slug ?? null, color: c.color, logoSrc: c.logoSrc } : null;
  } catch {
    return null;
  }
}

function writeCache(zone: BrandZone, brand: TenantBrand | null) {
  try {
    const next = brand ? JSON.stringify({ ...brand, css: brand.color ? brandCss(brand.color) : "" } satisfies Cached) : null;
    if (localStorage.getItem(KEY(zone)) === next) return;
    if (next === null) localStorage.removeItem(KEY(zone));
    else localStorage.setItem(KEY(zone), next);
  } catch {
    // Private mode / storage full: nothing to show from cache next time.
    return;
  }
  window.dispatchEvent(new Event(BRAND_CACHE_CHANGED));
}

/** Forget a portal's business look (on sign-out). */
export function clearCachedBrand(zone: BrandZone = "dashboard") {
  if (typeof window !== "undefined") writeCache(zone, null);
}

/** Fired after sign-in / sign-out / a brand edit so the provider fetches again. */
export const BRAND_CHANGED = "tenant-brand-changed";

export function announceBrandChange() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(BRAND_CHANGED));
}

/**
 * Ask the API which business this browser is signed in to (or which branch
 * this device is set up for). Undefined = couldn't tell right now (offline):
 * keep whatever is showing.
 */
export async function fetchTenantBrand(zone: BrandZone): Promise<TenantBrand | null | undefined> {
  const { bearer, device } = credentials(zone);
  if (!bearer && !device) {
    writeCache(zone, null);
    return null;
  }
  try {
    const res = await fetch(`${API_BASE}/branding`, {
      headers: {
        "X-App-Client": "tauri-pos-app",
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(device ? { "x-device-token": device } : {}),
      },
    });
    if (res.status === 401 || res.status === 403) {
      writeCache(zone, null);
      return null;
    }
    if (!res.ok) return undefined;
    const body = (await res.json()) as {
      data: { business: { id: string; name: string; slug?: string }; brand: { color: string | null; logo_version: string | null } } | null;
    };
    const d = body?.data;
    const brand: TenantBrand | null = d
      ? {
          businessId: d.business.id,
          name: d.business.name,
          slug: d.business.slug ?? null,
          color: normalizeHex(d.brand.color),
          logoSrc: brandLogoSrc(d.business.id, d.brand.logo_version),
        }
      : null;
    writeCache(zone, brand);
    return brand;
  } catch {
    return undefined;
  }
}

export const BRAND_STYLE_ID = "tenant-brand";

/** Put a business's theme on the page (or take it off with null). */
export function applyBrandCss(color: string | null) {
  let el = document.getElementById(BRAND_STYLE_ID) as HTMLStyleElement | null;
  if (!color) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement("style");
    el.id = BRAND_STYLE_ID;
    document.head.appendChild(el);
  }
  const css = brandCss(color);
  if (el.textContent !== css) el.textContent = css;
}

/**
 * Runs in <head> before the page paints: re-applies the cached business theme
 * so a reload never flashes the platform's colours first. Mirrors zoneFor().
 */
export const BRAND_BOOT_SCRIPT = `(function(){try{var p=location.pathname;if(/^\\/(c|t|pay)(\\/|$)/.test(p)||p==="/"||p==="/login")return;var q=/^\\/([^/]+)(\\/branch)?\\/?$/.exec(p);if(q&&!/^(${APP_ROOTS})$/.test(q[1]))return;var z=p.indexOf("/waiter")===0?"waiter":p.indexOf("/cashier")===0?"cashier":"dashboard";var b=JSON.parse(localStorage.getItem("pa_brand_"+z)||"null");if(b&&b.css){var s=document.createElement("style");s.id="${BRAND_STYLE_ID}";s.textContent=b.css;document.head.appendChild(s);}}catch(e){}})();`;
