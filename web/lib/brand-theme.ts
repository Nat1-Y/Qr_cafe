// One brand colour in, a whole calm theme out.
//
// A business picks a single colour. From it we work out every colour the
// screens use: the main button and its hover, the soft tint behind the
// current page in the sidebar, focus rings, chart colours, and, very faintly,
// the greys (so each business feels like itself without any heavy blocks of
// colour). Status colours (paid, late, error…) never change.
//
// Text must stay readable whatever someone picks, so a colour that's too
// light for white text (yellow, mint…) is darkened just enough for buttons.
//
// The same code runs on the server (guest page) and in the browser (staff
// screens and the live preview), so it has no dependencies.

export type ThemeVars = Record<string, string>;
export type BrandTheme = { light: ThemeVars; dark: ThemeVars; adjusted: boolean; color: string };

/** NYT Software Solutions navy: the platform's own colour, used when a business has none. */
export const PLATFORM_COLOR = "#032551";

/** Colours offered as one-tap picks in the brand picker. */
export const BRAND_SWATCHES = [
  "#032551", // navy
  "#107CE2", // blue
  "#0F766E", // teal
  "#15803D", // green
  "#630C0D", // maroon
  "#B91C1C", // red
  "#C2410C", // orange
  "#A16207", // amber
  "#7E22CE", // purple
  "#BE185D", // pink
  "#3F3F46", // graphite
] as const;

// ---------- colour maths (sRGB <-> OKLab/OKLCH) ----------

type RGB = [number, number, number];
type LCH = { l: number; c: number; h: number };

/** "#abc", "abc", "#AABBCC" → "#aabbcc"; anything else → null. */
export function normalizeHex(input: string | null | undefined): string | null {
  if (typeof input !== "string") return null;
  let s = input.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(s)) s = s.split("").map((ch) => ch + ch).join("");
  return /^[0-9a-f]{6}$/.test(s) ? `#${s}` : null;
}

function hexToRgb(input: string): RGB {
  const n = parseInt((normalizeHex(input) ?? "#000000").slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function rgbToHex([r, g, b]: RGB): string {
  const to = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function rgbToOklch(rgb: RGB): LCH {
  const [r, g, b] = rgb.map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(A, B);
  const h = ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return { l: L, c, h };
}

function oklchToLinear({ l, c, h }: LCH): RGB {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

const inGamut = (rgb: RGB) => rgb.every((v) => v >= -0.0005 && v <= 1.0005);

/** OKLCH → hex, lowering chroma (never lightness or hue) until it fits on screen. */
function oklch(l: number, c: number, h: number): string {
  const L = Math.min(1, Math.max(0, l));
  let lo = 0;
  let hi = Math.max(0, c);
  if (!inGamut(oklchToLinear({ l: L, c: hi, h }))) {
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear({ l: L, c: mid, h }))) lo = mid;
      else hi = mid;
    }
    hi = lo;
  }
  return rgbToHex(oklchToLinear({ l: L, c: hi, h }).map(fromLinear) as RGB);
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours (1–21). */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex).map((v) => Math.round(v * 255));
  return `rgb(${r} ${g} ${b} / ${Math.round(alpha * 100)}%)`;
}

/** Same hue, lightness moved until `against` reaches `ratio` contrast. */
function untilContrast(base: LCH, against: string, ratio: number, direction: "darker" | "lighter"): string {
  let l = base.l;
  let hex = oklch(l, base.c, base.h);
  for (let i = 0; i < 100 && contrast(hex, against) < ratio; i++) {
    l += direction === "darker" ? -0.01 : 0.01;
    hex = oklch(l, base.c, base.h);
  }
  return hex;
}

// ---------- the theme ----------

/**
 * Every theme token for one brand colour. `adjusted` is true when the colour
 * had to be darkened for readable button text (the picker says so).
 */
export function deriveTheme(input: string | null | undefined): BrandTheme {
  const color = normalizeHex(input) ?? PLATFORM_COLOR;
  const base = rgbToOklch(hexToRgb(color));
  const h = base.h;
  // Greys get a whisper of the brand's hue; grey brands stay neutral.
  const tint = Math.min(base.c, 0.12) / 0.12;
  const n = (l: number, c: number) => oklch(l, c * tint, h);

  // ----- light -----
  const primary = contrast(color, "#ffffff") >= 4.5 ? color : untilContrast(base, "#ffffff", 4.6, "darker");
  const p = rgbToOklch(hexToRgb(primary));
  const primaryHover = oklch(p.l - 0.06, p.c, h);
  // Eyebrow labels and small accents: a livelier step of the same colour,
  // still readable as small text on white.
  const accent = untilContrast({ l: Math.min(0.5, Math.max(p.l + 0.14, 0.4)), c: Math.max(p.c, Math.min(base.c * 1.25, 0.15)), h }, "#ffffff", 4.6, "darker");
  const background = n(0.985, 0.006);

  const light: ThemeVars = {
    "--background": background,
    "--foreground": n(0.22, 0.03),
    "--body": n(0.36, 0.03),
    "--card": "#ffffff",
    "--card-foreground": n(0.22, 0.03),
    "--popover": "#ffffff",
    "--popover-foreground": n(0.22, 0.03),
    "--primary": primary,
    "--primary-foreground": "#ffffff",
    "--primary-hover": primaryHover,
    "--secondary": n(0.966, 0.01),
    "--secondary-foreground": n(0.22, 0.03),
    "--muted": n(0.966, 0.01),
    "--muted-foreground": n(0.51, 0.035),
    "--accent": accent,
    "--accent-foreground": "#ffffff",
    "--highlight": oklch(0.955, Math.min(base.c, 0.06), h),
    "--highlight-foreground": primary,
    "--border": n(0.935, 0.012),
    "--input": n(0.9, 0.016),
    "--ring": rgba(primary, 0.32),
    "--row-hover": n(0.99, 0.004),
    "--chart-1": primary,
    "--chart-3": accent,
    "--chart-5": oklch(0.78, Math.min(base.c, 0.1), h),
    "--sidebar": "#ffffff",
    "--sidebar-foreground": n(0.36, 0.03),
    "--sidebar-muted": n(0.63, 0.03),
    "--sidebar-primary": primary,
    "--sidebar-primary-foreground": "#ffffff",
    "--sidebar-accent": rgba(primary, 0.07),
    "--sidebar-accent-foreground": primary,
    "--sidebar-border": n(0.945, 0.01),
    "--sidebar-ring": rgba(primary, 0.3),
    "--overlay": rgba(n(0.18, 0.03), 0.45),
    "--pop-shadow": `0 12px 32px -12px ${rgba(primary, 0.2)}`,
    "--brand": color,
    "--brand-soft": oklch(0.955, Math.min(base.c, 0.05), h),
  };

  // ----- dark -----
  const darkBg = n(0.17, 0.014);
  const darkPrimary = untilContrast({ l: Math.max(base.l, 0.72), c: Math.min(base.c, 0.15), h }, darkBg, 6, "lighter");
  const dp = rgbToOklch(hexToRgb(darkPrimary));
  const dark: ThemeVars = {
    "--background": darkBg,
    "--foreground": n(0.96, 0.008),
    "--body": n(0.86, 0.016),
    "--card": n(0.205, 0.016),
    "--card-foreground": n(0.96, 0.008),
    "--popover": n(0.205, 0.016),
    "--popover-foreground": n(0.96, 0.008),
    "--primary": darkPrimary,
    "--primary-foreground": n(0.17, 0.02),
    "--primary-hover": oklch(dp.l + 0.05, dp.c, h),
    "--secondary": n(0.245, 0.018),
    "--secondary-foreground": n(0.96, 0.008),
    "--muted": n(0.245, 0.018),
    "--muted-foreground": n(0.72, 0.025),
    "--accent": oklch(0.8, Math.min(base.c, 0.1), h),
    "--accent-foreground": n(0.17, 0.02),
    "--highlight": oklch(0.3, Math.min(base.c, 0.07), h),
    "--highlight-foreground": oklch(0.88, Math.min(base.c, 0.1), h),
    "--border": n(0.29, 0.02),
    "--input": n(0.33, 0.022),
    "--ring": rgba(darkPrimary, 0.45),
    "--row-hover": n(0.22, 0.016),
    "--chart-1": darkPrimary,
    "--chart-3": oklch(0.8, Math.min(base.c, 0.1), h),
    "--chart-5": oklch(0.86, Math.min(base.c, 0.08), h),
    "--sidebar": n(0.15, 0.014),
    "--sidebar-foreground": n(0.96, 0.008),
    "--sidebar-muted": n(0.72, 0.025),
    "--sidebar-primary": darkPrimary,
    "--sidebar-primary-foreground": n(0.17, 0.02),
    "--sidebar-accent": rgba(darkPrimary, 0.12),
    "--sidebar-accent-foreground": n(0.96, 0.008),
    "--sidebar-border": "rgb(255 255 255 / 7%)",
    "--sidebar-ring": rgba(darkPrimary, 0.5),
    "--overlay": "rgb(0 0 0 / 70%)",
    "--pop-shadow": "0 12px 32px -12px rgb(0 0 0 / 65%)",
    "--brand": color,
    "--brand-soft": oklch(0.3, Math.min(base.c, 0.06), h),
  };

  return { light, dark, adjusted: primary !== color, color };
}

const block = (vars: ThemeVars) =>
  Object.entries(vars)
    .map(([k, v]) => `${k}:${v};`)
    .join("");

/**
 * A stylesheet that re-themes the page. Beats the defaults in globals.css
 * (`:root` / `.dark`) by specificity, so it works wherever it's placed.
 * Only hex digits, numbers and fixed words go in — safe to inline.
 */
export function brandCss(input: string | null | undefined, opts: { lightOnly?: boolean } = {}): string {
  const t = deriveTheme(input);
  const light = `:root:not(.dark),:root.light{${block(t.light)}}`;
  return opts.lightOnly ? light : `${light}:root.dark{${block(t.dark)}}`;
}

/** The same theme as inline style for one element (the live preview). */
export function brandStyle(input: string | null | undefined, mode: "light" | "dark" = "light"): Record<string, string> {
  return deriveTheme(input)[mode];
}

/** A few strong colours in a logo, most used first: suggestions for the picker. */
export function logoColors(pixels: Uint8ClampedArray, max = 5): string[] {
  const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a < 200) continue;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    const { l, c } = rgbToOklch([r / 255, g / 255, b / 255]);
    // Skip near-white, near-black and grey: backgrounds and outlines.
    if (l > 0.93 || l < 0.12 || c < 0.035) continue;
    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += r; e.g += g; e.b += b;
    buckets.set(key, e);
  }
  const ranked = [...buckets.values()].sort((x, y) => y.n - x.n);
  const out: { hex: string; lch: LCH }[] = [];
  for (const e of ranked) {
    const hex = rgbToHex([e.r / e.n / 255, e.g / e.n / 255, e.b / e.n / 255]);
    const lch = rgbToOklch(hexToRgb(hex));
    // Keep picks visibly different from each other.
    const near = out.some((o) => Math.abs(o.lch.l - lch.l) < 0.08 && Math.min(Math.abs(o.lch.h - lch.h), 360 - Math.abs(o.lch.h - lch.h)) < 18);
    if (!near) out.push({ hex, lch });
    if (out.length >= max) break;
  }
  return out.map((o) => o.hex);
}
