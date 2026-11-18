import { Metadata } from "next";
import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Teach tailwind-merge the Buna type scale, radii and shadow so e.g.
// "text-eyebrow text-success" keeps both the size and the colour.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["title", "section", "kpi", "meta", "eyebrow"],
      radius: ["card", "field"],
      shadow: ["pop"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Orders are keyed by UUID in the backend but staff refer to them by a short
// number. Deterministically fold the UUID into a positive integer for display.
export function uuidToDisplayId(uuid: string | null | undefined): number {
  if (!uuid) return 0;
  let hash = 0;
  for (let i = 0; i < uuid.length; i++) {
    const char = uuid.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash);
}

/**
 * Display label for an order's tracking number. Prefers the backend-assigned
 * per-branch serial (`order_number`); falls back to the UUID-derived id for
 * legacy orders so something stable always renders.
 */
export function formatOrderNumber(
  order: { order_number?: number | null; id?: string | null } | null | undefined,
): string {
  const serial = order?.order_number;
  if (serial != null && Number(serial) > 0) return `#${serial}`;
  return `#${uuidToDisplayId(order?.id)}`;
}

export function generateMeta({
  title,
  description,
  canonical,
}: {
  title: string;
  description: string;
  canonical: string;
}): Metadata {
  return {
    title: `${title} · ፍቅሬ ኩንስፓኛ`,
    description: description,
    metadataBase: new URL(`https://qrcafe.fikrekunspagna22.com`),
    alternates: {
      canonical: `/dashboard${canonical}`,
    },
  };
}
