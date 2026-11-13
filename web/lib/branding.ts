// Platform admin calls for a business's logo and brand colour
// (backend/src/modules/branding, routes under /platform/businesses/:id/brand).

import { apiFetch } from "@/lib/api";
import { announceBrandChange, brandLogoSrc } from "@/lib/tenant-brand";

export interface BrandInfo {
  color: string | null;
  logo_version: string | null;
}

export const NO_BRAND: BrandInfo = { color: null, logo_version: null };

/** Where a business's logo is shown from, or null when it has none. */
export function businessLogoSrc(businessId: string, brand: BrandInfo | null | undefined): string | null {
  return brandLogoSrc(businessId, brand?.logo_version);
}

async function done(p: Promise<{ data: { brand: BrandInfo } }>): Promise<BrandInfo> {
  const res = await p;
  // If the admin is looking at a business they're also signed in to, repaint.
  announceBrandChange();
  return res.data.brand;
}

export const BusinessBrand = {
  /** null = back to the platform colour. */
  setColor: (businessId: string, color: string | null) =>
    done(apiFetch(`/platform/businesses/${businessId}/brand`, { method: "PUT", body: JSON.stringify({ color }) })),
  /** The picture itself, already shrunk (lib/image-prep.ts, LOGO_SHAPE). */
  putLogo: (businessId: string, image: Blob) =>
    done(
      apiFetch(`/platform/businesses/${businessId}/brand/logo`, {
        method: "PUT",
        body: image,
        headers: { "Content-Type": image.type },
      }),
    ),
  removeLogo: (businessId: string) => done(apiFetch(`/platform/businesses/${businessId}/brand/logo`, { method: "DELETE" })),
};
