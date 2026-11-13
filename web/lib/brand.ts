// The platform's own brand: NYT Software Solutions. This is what everyone sees
// before signing in, and what platform admins always see. A business's own
// logo and colour take over once its people sign in (lib/tenant-brand.ts).

/** Colours for places CSS variables can't reach: the browser theme-color meta and the PWA manifests. Mirrors app/globals.css. */
export const BRAND = {
  canvas: "#f8fafd",
  canvasNight: "#0d1014",
  primary: "#032551",
  blue: "#107ce2",
} as const;

export const PLATFORM = {
  /** The company. */
  company: "NYT Software Solutions",
  /** The product people sign in to. */
  product: "QR Café",
  /** Browser tab / installed app name. */
  full: "QR Café · NYT Software Solutions",
  description: "Menus, QR ordering, tills and reports for cafés and restaurants.",
  /** Square mark (just the NYT letters) and the full lock-up, both transparent PNGs. */
  mark: "/brand/nyt-mark.png",
  logo: "/brand/nyt-logo.png",
} as const;
