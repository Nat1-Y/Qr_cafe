// Server-side: the name and look of a business's own sign-in page (/<slug>).

import { SERVER_API } from "@/lib/customer/server";
import { isBusinessSlug } from "@/lib/business-link";
import { normalizeHex } from "@/lib/brand-theme";
import { brandLogoSrc, type TenantBrand } from "@/lib/tenant-brand";

export interface BusinessPage {
  brand: TenantBrand & { slug: string };
}

/** Null = no such page (unknown or reserved short name). Throws when the API can't be reached. */
export async function loadBusinessPage(slug: string): Promise<BusinessPage | null> {
  const s = slug.toLowerCase();
  if (!isBusinessSlug(s)) return null;
  const res = await fetch(`${SERVER_API}/public/brand/by-slug/${encodeURIComponent(s)}`, {
    next: { revalidate: 60 },
    signal: AbortSignal.timeout(4000),
  });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`business page ${s}: ${res.status}`);
  const body = (await res.json()) as {
    data: { business: { id: string; name: string; slug: string }; brand: { color: string | null; logo_version: string | null } };
  };
  const { business, brand } = body.data;
  return {
    brand: {
      businessId: business.id,
      name: business.name,
      slug: business.slug,
      color: normalizeHex(brand.color),
      logoSrc: brandLogoSrc(business.id, brand.logo_version),
    },
  };
}
