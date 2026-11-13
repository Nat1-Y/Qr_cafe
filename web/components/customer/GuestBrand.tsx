"use client";

import { useEffect } from "react";
import { brandCss, normalizeHex } from "@/lib/brand-theme";

const ID = "guest-brand";

/**
 * The business's colour on the guest page, in the first HTML (server
 * rendered) so the menu never flashes another colour. Guests always get the
 * light theme, so only the light half is needed.
 */
export function GuestBrandStyle({ color }: { color: string | null }) {
  const hex = normalizeHex(color);
  if (!hex) return null;
  return <style id={ID} dangerouslySetInnerHTML={{ __html: brandCss(hex, { lightOnly: true }) }} />;
}

/** Keeps the page's colour in step when the info was fetched in the browser. */
export function useGuestBrand(color: string | null) {
  useEffect(() => {
    const hex = normalizeHex(color);
    let el = document.getElementById(ID) as HTMLStyleElement | null;
    if (!hex) return;
    if (!el) {
      el = document.createElement("style");
      el.id = ID;
      document.head.appendChild(el);
    }
    const css = brandCss(hex, { lightOnly: true });
    if (el.textContent !== css) el.textContent = css;
  }, [color]);
}
