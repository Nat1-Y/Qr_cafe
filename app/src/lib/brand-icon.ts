// The till window's own icon (taskbar, Alt+Tab, title bar) follows the
// business, like the logo inside the app: NYT's until the device is set up
// for a branch, then that business's logo (or its initials if it has none).
// The desktop shortcut and installer stay NYT: one installer serves every business.

import { useEffect } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useTenantBrand, type TenantBrand } from '@/lib/tenant-brand';

const SIZE = 256;
const NYT_ICON = '/assets/nyt-app-icon.png';
/** The till's main blue (--primary). */
const PRIMARY = '#0b72d0';

/** "Fikre Kunspagna" → "FK", "Tomoca" → "TO". */
export function brandInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('logo failed to load'));
    img.src = src;
  });
}

/** A square PNG: the logo on a white rounded tile, or the initials on a blue circle. */
async function iconFor(brand: TenantBrand): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');

  // A logo that can't be loaded (offline, not cached) falls back to the initials.
  const img = brand.logoSrc ? await loadImage(brand.logoSrc).catch(() => null) : null;
  if (img) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(0, 0, SIZE, SIZE, 56);
    ctx.fill();
    const pad = 20;
    const box = SIZE - pad * 2;
    const scale = Math.min(box / img.naturalWidth, box / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.drawImage(img, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
  } else {
    ctx.fillStyle = PRIMARY;
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${SIZE * 0.42}px "Figtree Variable", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(brandInitials(brand.name), SIZE / 2, SIZE / 2 + SIZE * 0.02);
  }

  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('no png');
  return new Uint8Array(await blob.arrayBuffer());
}

/** Keeps the window icon in step with whose till this is. Mounted once (App). */
export function useWindowIcon() {
  const brand = useTenantBrand();
  const key = brand ? `${brand.businessId}|${brand.name}|${brand.logoSrc ?? ''}` : '';

  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    let cancelled = false;
    void (async () => {
      try {
        const bytes = brand
          ? await iconFor(brand)
          : new Uint8Array(await (await fetch(NYT_ICON)).arrayBuffer());
        if (!cancelled) await getCurrentWindow().setIcon(bytes);
      } catch {
        // Mobile, or the logo couldn't be drawn: keep the icon that's showing.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` sums up `brand`
  }, [key]);
}
