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
