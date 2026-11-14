// The platform's own brand: NYT Software Solutions. Every screen uses NYT's
// colours. The only thing a business changes is its logo (and name), shown
// once its people sign in and on its guest menu (lib/tenant-brand.ts).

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
  /** The company website, and how it's written on screen and on paper. */
  website: "https://nyttechnology.com",
  websiteLabel: "nyttechnology.com",
} as const;

/** Where an NYT link was shown. Sent with the link so the website's analytics can tell which spot brings visitors. */
export type PromoPlacement = "guest-menu" | "guest-orders" | "guest-welcome" | "staff-sidebar" | "sign-in" | "business-sign-in";

/** The NYT website, tagged with where the link was shown. */
export function nytLink(placement: PromoPlacement): string {
  const q = new URLSearchParams({ utm_source: "qrcafe", utm_medium: "referral", utm_campaign: "powered-by", utm_content: placement });
  return `${PLATFORM.website}/?${q}`;
}
