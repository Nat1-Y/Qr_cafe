import React from "react";
import type { Metadata } from "next";

// The kitchen/bar order tablet. Its own install file, so "Add to Home Screen"
// on the tablet opens straight on the orders.
export const metadata: Metadata = {
  title: "Order tablet",
  manifest: "/kitchen.webmanifest",
  // Its own orange icon, so the tablet app is easy to tell from the others.
  icons: { apple: "/icons/tablet-apple-touch-icon.png", icon: "/icons/tablet-icon-192.png" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Orders" },
};

export default function KitchenLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen text-body">{children}</div>;
}
