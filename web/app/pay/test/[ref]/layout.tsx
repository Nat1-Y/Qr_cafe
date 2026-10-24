import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

// The mock payment gateway's checkout page. Private to the paying guest.
export const metadata: Metadata = {
  title: "Test payment",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f1f3f9",
};

export default function TestPaymentLayout({ children }: { children: ReactNode }) {
  return children;
}
