import { BRAND } from "@/lib/brand";
import { loadBusinessPage } from "@/lib/business-page";

/** Home-screen app for a business's own sign-in page: its name, its logo, opens /<slug>. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await loadBusinessPage(slug).catch(() => null);
  if (!page) return new Response(null, { status: 404 });
  const { brand } = page;
  const icons = brand.logoSrc
    ? [
        { src: brand.logoSrc, sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ]
    : [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ];
  const manifest = {
    id: `/${brand.slug}`,
    name: brand.name,
    short_name: shortName(brand.name),
    description: `${brand.name}: menu, orders and till.`,
    start_url: `/${brand.slug}`,
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: BRAND.canvas,
    theme_color: BRAND.canvas,
    icons,
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=300" },
  });
}

/** Home-screen label: whole words up to ~14 characters ("Fikre Kunspagna" → "Fikre"). */
function shortName(name: string): string {
  if (name.length <= 14) return name;
  let out = "";
  for (const word of name.split(/\s+/)) {
    if (out && (out + " " + word).length > 14) break;
    out = out ? `${out} ${word}` : word;
  }
  return out.slice(0, 14);
}
