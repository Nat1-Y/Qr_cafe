import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { BRAND } from "@/lib/brand";

// Old per-table QR cards: they redirect to the café's ordering page. Never indexed.
export const metadata: Metadata = {
  title: "Order from your table",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: BRAND.canvas },
    { media: "(prefers-color-scheme: dark)", color: BRAND.canvasNight },
  ],
};

export default function OldTableCardLayout({ children }: { children: ReactNode }) {
  return children;
}
