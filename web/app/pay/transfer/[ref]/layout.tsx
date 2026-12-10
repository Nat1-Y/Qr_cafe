import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { BRAND } from "@/lib/brand";

// "Pay by transfer" for a QR order. Private to the paying guest.
export const metadata: Metadata = {
  title: "Pay by transfer",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: BRAND.canvas,
  colorScheme: "light",
};

export default function TransferPaymentLayout({ children }: { children: ReactNode }) {
  return children;
}
