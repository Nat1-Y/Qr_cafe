import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { BranchSignIn } from "@/components/auth/branch-sign-in";
import { TenantBrandOverride } from "@/components/brand/tenant-brand";
import { BRAND } from "@/lib/brand";
import { brandCss } from "@/lib/brand-theme";
import { loadBusinessPage } from "@/lib/business-page";

type Props = { params: Promise<{ slug: string }> };

/**
 * A business's own staff sign-in (/fikre/branch): managers, food & drinks
 * managers and finance. Same device set-up and sign-in as /branch, in the
 * business's look from the first screen, and only for that business.
 */
export default async function BusinessStaffSignInPage({ params }: Props) {
  const { slug } = await params;
  const page = await loadBusinessPage(slug);
  if (!page) notFound();
  if (slug !== page.brand.slug) redirect(`/${page.brand.slug}/branch`);
  // Already signed in on this device: straight to their landing page (proxy.ts picks it).
  if ((await cookies()).get("pa_token")?.value) redirect("/");

  const { brand } = page;
  return (
    <>
      {brand.color ? <style id="business-page-brand" dangerouslySetInnerHTML={{ __html: brandCss(brand.color) }} /> : null}
      <TenantBrandOverride brand={brand}>
        <BranchSignIn business={{ businessId: brand.businessId, slug: brand.slug, name: brand.name }} />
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
    title: { absolute: `Staff sign-in · ${brand.name}` },
    description: `Managers, food & drinks and finance sign in to ${brand.name}.`,
    robots: { index: false, follow: false },
    manifest: `/${brand.slug}/manifest.webmanifest`,
    appleWebApp: { capable: true, statusBarStyle: "default", title: brand.name },
    icons: brand.logoSrc ? { apple: brand.logoSrc, icon: brand.logoSrc } : undefined,
  };
}

export const viewport: Viewport = { themeColor: BRAND.canvas };
