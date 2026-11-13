import React from "react";
import type { Metadata, Viewport } from "next";
import { Noto_Sans_Ethiopic, Outfit } from "next/font/google";
import { cn } from "@/lib/utils";
import { ThemeProvider } from "next-themes";

import "./globals.css";

import { BRAND, BRAND_NAME } from "@/lib/brand";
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
  title: { default: BRAND_NAME.full, template: `%s · ${BRAND_NAME.am}` },
  description: `${BRAND_NAME.en} — café management and point of sale.`,
  applicationName: BRAND_NAME.en,
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: BRAND_NAME.am,
  },
  icons: {
    apple: "/icons/apple-touch-icon.png",
    icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: BRAND.sidebar },
    { media: "(prefers-color-scheme: dark)", color: BRAND.sidebarNight },
  ],
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={cn(outfit.variable, ethiopic.variable)} suppressHydrationWarning>
      <body suppressHydrationWarning className="bg-background font-sans">
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem
          disableTransitionOnChange>
          {children}
          <PWARegister />
          <Toaster position="top-center" />
          <TopLoader />
        </ThemeProvider>
      </body>
    </html>
  );
}
