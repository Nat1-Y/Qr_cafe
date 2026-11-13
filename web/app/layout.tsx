import React from "react";
import type { Metadata, Viewport } from "next";
import { Noto_Sans_Ethiopic, Outfit } from "next/font/google";
import { cn } from "@/lib/utils";
import { AppThemeProvider } from "@/components/app-theme-provider";

import "./globals.css";

import { BRAND, PLATFORM } from "@/lib/brand";
import { BRAND_BOOT_SCRIPT } from "@/lib/tenant-brand";
import { TenantBrandProvider } from "@/components/brand/tenant-brand";
import { Toaster } from "@/components/ui/sonner";
import { TopLoader } from "@/components/top-loader";
import { PWARegister } from "@/components/pwa-register";

const outfit = Outfit({
  subsets: ["latin", "latin-ext"],
  variable: "--font-outfit",
  display: "swap",
});

// Fallback for Amharic text. Only fetched when Ethiopic glyphs appear.
const ethiopic = Noto_Sans_Ethiopic({
  subsets: ["ethiopic"],
  variable: "--font-ethiopic",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: { default: PLATFORM.full, template: `%s · ${PLATFORM.product}` },
  description: PLATFORM.description,
  applicationName: PLATFORM.product,
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: PLATFORM.product,
  },
  icons: {
    apple: "/icons/apple-touch-icon.png",
    icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: BRAND.canvas },
    { media: "(prefers-color-scheme: dark)", color: BRAND.canvasNight },
  ],
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={cn(outfit.variable, ethiopic.variable)} suppressHydrationWarning>
      <head>
        {/* Re-applies a signed-in business's colours before first paint (lib/tenant-brand.ts). */}
        <script dangerouslySetInnerHTML={{ __html: BRAND_BOOT_SCRIPT }} />
      </head>
      <body suppressHydrationWarning className="bg-background font-sans">
        <AppThemeProvider>
          <TenantBrandProvider>{children}</TenantBrandProvider>
          <PWARegister />
          <Toaster position="top-center" />
          <TopLoader />
        </AppThemeProvider>
      </body>
    </html>
  );
}
