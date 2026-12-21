import React from "react";
import type { Metadata } from "next";

// The kitchen/bar order tablet. Its own install file, so "Add to Home Screen"
// on the tablet opens straight on the orders.
export const metadata: Metadata = {
  title: "Order tablet",
  manifest: "/kitchen.webmanifest",
};

export default function KitchenLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen text-body">{children}</div>;
}
