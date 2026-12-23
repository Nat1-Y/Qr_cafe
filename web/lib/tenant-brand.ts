// Which business a staff screen shows.
//
// The colours are always NYT Software Solutions' own (app/globals.css). The
// only thing that changes per business is its logo and name: shown once its
// people sign in, or on a device set up for one of its branches.
//
// The name and logo are cached per portal so a reload shows them straight
// away, then refreshed from the API.

import { API_BASE, getToken } from "@/lib/api";
import { getDeviceToken } from "@/lib/device";
import { businessPageOf } from "@/lib/business-link";

export type BrandZone = "dashboard" | "waiter" | "cashier";

export interface TenantBrand {
  businessId: string;
  name: string;
  /** Short name = the business's own sign-in page (/<slug>). */
  slug?: string | null;
  logoSrc: string | null;
}

export const brandCacheKey = (zone: BrandZone) => `pa_brand_${zone}`;
const KEY = brandCacheKey;

/** Fired whenever a cached look is written or cleared (the provider re-reads it). */
export const BRAND_CACHE_CHANGED = "tenant-brand-cache";

/**
 * Pages that never take the cached business look: guest pages and business
 * sign-in pages (/<slug>) theme themselves; /login is the platform's front door.
 */
export function zoneFor(pathname: string): BrandZone | null {
  if (/^\/(c|t|pay)(\/|$)/.test(pathname)) return null;
  if (pathname === "/" || pathname === "/login" || pathname === "/admin") return null;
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
  if (zone === "cashier") return { bearer: readCookie("cp_token"), device: readDevice("cp_device") };
  return { bearer: getToken(), device: getDeviceToken() };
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
    const c = JSON.parse(raw || "null") as TenantBrand | null;
    return c?.businessId ? { businessId: c.businessId, name: c.name, slug: c.slug ?? null, logoSrc: c.logoSrc } : null;
  } catch {
    return null;
  }
}

function writeCache(zone: BrandZone, brand: TenantBrand | null) {
  try {
    const next = brand ? JSON.stringify(brand satisfies TenantBrand) : null;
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
      data: { business: { id: string; name: string; slug?: string }; brand: { logo_version: string | null } } | null;
    };
    const d = body?.data;
    const brand: TenantBrand | null = d
      ? {
          businessId: d.business.id,
          name: d.business.name,
          slug: d.business.slug ?? null,
          logoSrc: brandLogoSrc(d.business.id, d.brand.logo_version),
        }
      : null;
    writeCache(zone, brand);
    return brand;
  } catch {
    return undefined;
  }
}
