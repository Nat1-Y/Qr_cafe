import { cookies } from "next/headers";
import { setupFromText, setupToText } from "@/lib/waiter/setup-text";

const MANIFEST = {
  "id": "/waiter",
  "name": "QR Café — Waiter",
  "short_name": "Waiter",
  "description": "Waiter portal for taking and managing café orders.",
  "start_url": "/waiter",
  "scope": "/waiter",
  "display": "standalone",
  "orientation": "any",
  "background_color": "#e6f3ff",
  "theme_color": "#e6f3ff",
  "icons": [
    {
      "src": "/icons/icon-192.png",
      "sizes": "192x192",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icons/icon-512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icons/icon-maskable-512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "maskable"
    }
  ]
};

/**
 * The waiter app's install file. On a phone that is set up, the app's start
 * address carries the set-up after the # (never sent to a server by the
 * browser), so the installed app still knows its branch after the phone's
 * browser data is cleared. Signing in always still needs the waiter's PIN.
 */
export async function GET() {
  const setup = setupFromText((await cookies()).get("wp_device")?.value);
  const manifest = setup ? { ...MANIFEST, start_url: `/waiter#phone=${setupToText(setup)}` } : MANIFEST;
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "private, no-store" },
  });
}
