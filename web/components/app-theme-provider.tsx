"use client";

import type { ReactNode } from "react";
import { ThemeProvider } from "next-themes";

/**
 * The whole system is light only: staff screens and the guest QR menu.
 * The theme is forced, so an old "dark" choice saved in the browser or a
 * dark phone setting never changes the look.
 */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" forcedTheme="light" enableSystem={false} disableTransitionOnChange>
      {children}
    </ThemeProvider>
  );
}
