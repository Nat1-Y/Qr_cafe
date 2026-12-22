import { BRAND } from "@/lib/brand";

const ICONS = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];

const PERSON_ID = /^[0-9a-f-]{36}$/i;

/**
 * One person's own app on a phone or tablet set up with their sign-in QR code
 * (/branch/pin?p=<id>&n=<name>). Its own id, so 2–3 storekeepers can each
 * install an icon with their name on the same tablet; each icon opens that
 * person's PIN keypad.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("p") ?? "";
  const name = (url.searchParams.get("n") ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!PERSON_ID.test(id)) {
    return Response.redirect(new URL("/manifest.webmanifest", url), 302);
  }
  const first = name.split(" ")[0] || "Staff";
  const manifest = {
    id: `/branch/pin?p=${id}`,
    name: name ? `${name} — QR Café` : "QR Café",
    short_name: first.slice(0, 12),
    description: "Your own sign-in: type your PIN.",
    start_url: `/branch/pin?p=${id}${name ? `&n=${encodeURIComponent(name)}` : ""}`,
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: BRAND.canvas,
    theme_color: BRAND.canvas,
    icons: ICONS,
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "private, no-store" },
  });
}
