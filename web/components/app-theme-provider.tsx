"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ThemeProvider } from "next-themes";

/**
 * Staff screens follow the user's light/dark choice. The guest QR menu
 * (/c/...) is always light: a bright, airy page reads best for food photos
 * and for guests who just scanned a code, whatever their phone is set to.
 */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const guest = pathname === "/c" || pathname.startsWith("/c/");
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem forcedTheme={guest ? "light" : undefined} disableTransitionOnChange>
      {children}
    </ThemeProvider>
  );
}
