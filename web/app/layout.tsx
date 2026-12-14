import React from "react";
import type { Metadata, Viewport } from "next";
import { Figtree, Noto_Sans_Ethiopic } from "next/font/google";
import { cn } from "@/lib/utils";
import { AppThemeProvider } from "@/components/app-theme-provider";

import "./globals.css";

import { BRAND, PLATFORM } from "@/lib/brand";
import { TenantBrandProvider } from "@/components/brand/tenant-brand";
import { Toaster } from "@/components/ui/sonner";
import { TopLoader } from "@/components/top-loader";
import { PWARegister } from "@/components/pwa-register";
import { cookies } from "next/headers";
import { LangProvider } from "@/lib/i18n/lang-provider";
import { langFromCookie, LANG_COOKIE } from "@/lib/i18n";

// Light, open letters with room inside them: part of the "fresh air" look.
const latin = Figtree({
  subsets: ["latin", "latin-ext"],
  variable: "--font-latin",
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
  themeColor: BRAND.canvas,
};

export default async function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Amharic unless this device chose English (see lib/i18n).
  const lang = langFromCookie(`${LANG_COOKIE}=${(await cookies()).get(LANG_COOKIE)?.value ?? ""}`);
  return (
    <html lang={lang} className={cn(latin.variable, ethiopic.variable)} suppressHydrationWarning>
      {/* No background here: the sky behind every screen is drawn in globals.css. */}
      <body suppressHydrationWarning className="font-sans">
        <LangProvider lang={lang}>
          <AppThemeProvider>
            <TenantBrandProvider>{children}</TenantBrandProvider>
            <PWARegister />
            <Toaster position="top-center" />
            <TopLoader />
          </AppThemeProvider>
        </LangProvider>
      </body>
    </html>
  );
}
