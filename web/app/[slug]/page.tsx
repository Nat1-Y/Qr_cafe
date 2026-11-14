import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { OwnerSignIn } from "@/components/auth/owner-sign-in";
import { TenantBrandOverride } from "@/components/brand/tenant-brand";
import { BRAND } from "@/lib/brand";
import { brandCss } from "@/lib/brand-theme";
import { loadBusinessPage } from "@/lib/business-page";

type Props = { params: Promise<{ slug: string }> };

/**
 * A business's own sign-in page, e.g. /fikre: its logo, name and colours from
 * the very first paint, and only its owners can sign in here. Unknown short
 * names are a plain 404.
 */
export default async function BusinessSignInPage({ params }: Props) {
  const { slug } = await params;
  const page = await loadBusinessPage(slug);
  if (!page) notFound();
  // One address per business: /Fikre → /fikre.
  if (slug !== page.brand.slug) redirect(`/${page.brand.slug}`);
  // Already signed in on this device: straight to their dashboard (proxy.ts picks it).
  if ((await cookies()).get("pa_token")?.value) redirect("/");

  const { brand } = page;
  return (
    <>
      {brand.color ? <style id="business-page-brand" dangerouslySetInnerHTML={{ __html: brandCss(brand.color) }} /> : null}
      <TenantBrandOverride brand={brand}>
        <OwnerSignIn business={{ slug: brand.slug, name: brand.name }} />
      </TenantBrandOverride>
    </>
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await loadBusinessPage(slug).catch(() => null);
  if (!page) return { title: "Page not found", robots: { index: false } };
  const { brand } = page;
  return {
    title: { absolute: `Sign in · ${brand.name}` },
    description: `Sign in to ${brand.name} on QR Café.`,
    robots: { index: false, follow: false },
    // Saved to a phone's home screen, it opens this page with the business's name and logo.
    manifest: `/${brand.slug}/manifest.webmanifest`,
    appleWebApp: { capable: true, statusBarStyle: "default", title: brand.name },
    icons: brand.logoSrc ? { apple: brand.logoSrc, icon: brand.logoSrc } : undefined,
  };
}

export const viewport: Viewport = { themeColor: BRAND.canvas };
