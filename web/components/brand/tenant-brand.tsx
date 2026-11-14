"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";

import {
  BRAND_CACHE_CHANGED,
  BRAND_CHANGED,
  fetchTenantBrand,
  parseCachedBrand,
  readCachedBrandRaw,
  zoneFor,
  type TenantBrand,
} from "@/lib/tenant-brand";

const Ctx = createContext<TenantBrand | null>(null);

/** The signed-in business's name and logo; null = the platform's own look. */
export function useTenantBrand(): TenantBrand | null {
  return useContext(Ctx);
}

/** A page that already knows whose it is (a business's own sign-in page) says so here. */
export function TenantBrandOverride({ brand, children }: { brand: TenantBrand; children: ReactNode }) {
  return <Ctx.Provider value={brand}>{children}</Ctx.Provider>;
}

function subscribe(onChange: () => void) {
  window.addEventListener(BRAND_CACHE_CHANGED, onChange);
  // Another tab signed in or out.
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(BRAND_CACHE_CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * Puts the signed-in business's logo and name on every staff screen; the
 * colours stay NYT's. Guest pages and /login are left alone (see zoneFor).
 * What's shown comes from a per-portal cache that the API keeps fresh; the
 * server renders the platform look and the browser swaps in the cached one
 * right after (no hydration mismatch).
 */
export function TenantBrandProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const zone = zoneFor(pathname);
  const raw = useSyncExternalStore(
    subscribe,
    () => readCachedBrandRaw(zone),
    () => null,
  );
  const brand = useMemo(() => (zone ? parseCachedBrand(raw) : null), [zone, raw]);
  const [tick, setTick] = useState(0);

  // Sign-in, sign-out and brand edits ask for a fresh look.
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    window.addEventListener(BRAND_CHANGED, bump);
    return () => window.removeEventListener(BRAND_CHANGED, bump);
  }, []);

  // Ask the API (it updates the cache, which re-renders through the store).
  useEffect(() => {
    if (zone) void fetchTenantBrand(zone);
  }, [zone, tick]);

  return <Ctx.Provider value={brand}>{children}</Ctx.Provider>;
}
