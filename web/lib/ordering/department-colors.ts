/**
 * Bold, distinct colours for menu departments (main categories), so a waiter
 * can tell them apart at a glance. Every colour carries white text at a
 * readable contrast.
 *
 * A department's colour comes from its slug, so it stays the same between
 * visits and a newly created department picks up a colour of its own with
 * no setup. Within one screen no two departments share a colour while the
 * palette lasts: when two slugs want the same colour, the later one takes the
 * next free one.
 */
export const DEPARTMENT_PALETTE = [
  "#0b72d0", // blue
  "#d9601a", // orange
  "#13875c", // green
  "#c9345a", // rose
  "#6a4fc9", // violet
  "#0b7d86", // teal
  "#b07a00", // amber
  "#a1309e", // magenta
  "#3f5bd9", // indigo
  "#b4421f", // brick
  "#4d7c0f", // olive
  "#475569", // slate
] as const;

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

/** Colour for a single department, from its slug alone. */
export const departmentColor = (slug: string) =>
  DEPARTMENT_PALETTE[hash(String(slug || "").toLowerCase()) % DEPARTMENT_PALETTE.length];

/**
 * Colours for a set of departments shown together, keyed by slug: each one
 * gets its own colour until the palette runs out.
 */
export const departmentColors = (slugs: string[]): Record<string, string> => {
  const n = DEPARTMENT_PALETTE.length;
  const taken = new Set<number>();
  const out: Record<string, string> = {};
  for (const slug of slugs) {
    if (out[slug]) continue;
    let i = hash(String(slug || "").toLowerCase()) % n;
    if (taken.size < n) {
      while (taken.has(i)) i = (i + 1) % n;
    }
    taken.add(i);
    out[slug] = DEPARTMENT_PALETTE[i];
  }
  return out;
};

/**
 * Screen colours built from one department colour, as CSS variables. Set on
 * the page root they re-tint everything that uses the theme (buttons, prices,
 * pale highlights, focus rings, pop-ups), so the whole screen wears the
 * picked department's colour while staying light.
 */
export const departmentTheme = (color: string): Record<string, string> => ({
  "--primary": color,
  "--primary-hover": `color-mix(in oklab, ${color} 84%, black)`,
  "--highlight": `color-mix(in oklab, ${color} 13%, white)`,
  "--highlight-foreground": `color-mix(in oklab, ${color} 78%, black)`,
  "--ring": `color-mix(in srgb, ${color} 24%, transparent)`,
  "--background": `color-mix(in oklab, ${color} 5%, white)`,
  "--muted": `color-mix(in oklab, ${color} 8%, white)`,
  "--secondary": `color-mix(in oklab, ${color} 8%, white)`,
  "--overlay": `color-mix(in srgb, color-mix(in oklab, ${color} 22%, white) 62%, transparent)`,
  "--glow-shadow": `0 10px 24px -10px color-mix(in srgb, ${color} 58%, transparent)`,
  "--soft-shadow": `0 1px 2px color-mix(in srgb, ${color} 5%, transparent), 0 12px 32px -16px color-mix(in srgb, ${color} 24%, transparent)`,
});

/**
 * The bold, solid tile in a department's colour (white text on top). The same
 * tile on the waiter's menu and the owner's Menu page. `picked` is a deeper
 * shade with a ring around it.
 */
export const departmentTile = (color: string, picked = false) => ({
  "--c": color,
  backgroundImage: picked
    ? "linear-gradient(150deg, color-mix(in oklab, var(--c) 88%, black) 0%, color-mix(in oklab, var(--c) 72%, black) 100%)"
    : "linear-gradient(150deg, color-mix(in oklab, var(--c) 88%, white) 0%, var(--c) 55%, color-mix(in oklab, var(--c) 90%, black) 100%)",
  boxShadow: picked
    ? "inset 0 0 0 3px rgb(255 255 255 / 85%), 0 0 0 3px var(--background), 0 0 0 6px var(--c), 0 16px 30px -14px color-mix(in srgb, var(--c) 75%, transparent)"
    : "0 14px 28px -16px color-mix(in srgb, var(--c) 70%, transparent), 0 2px 4px color-mix(in srgb, var(--c) 18%, transparent)",
});
