// Whose till this is.
//
// Before a device is set up for a branch, the till wears NYT Software
// Solutions' own logo. Once it is (and on every screen after signing in) it
// shows that business's logo and name, from GET /api/branding, the same
// source the web app uses (web/lib/tenant-brand.ts).
//
// The look is cached in localStorage, logo included (as a data URL), so the
// till shows the right business straight away and keeps showing it offline.

import { useSyncExternalStore } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { api, API_BASE_URL } from '@/infrastructure/api/http-client';
import { getDeviceToken } from '@/shared/utils/deviceToken';
import { getSessionUser } from '@/shared/utils/sessionUser';

export interface TenantBrand {
  businessId: string;
  name: string;
  /** Changes whenever the logo does; null = the business has no logo. */
  logoVersion: string | null;
  /** What an <img> shows: a cached data URL, or the API address while offline-caching failed. */
  logoSrc: string | null;
}

export const PLATFORM = {
  company: 'NYT Software Solutions',
  product: 'QR Café',
  /** Window title before a business is known. */
  full: 'QR Café · NYT Software Solutions',
  mark: '/assets/nyt-mark.png',
  logo: '/assets/nyt-logo.png',
  website: 'nyttechnology.com',
  /** NYT logo colours. */
  navy: '#032551',
  blue: '#107CE2',
} as const;

const KEY = 'till_brand_v1';
/** Logos bigger than this are shown from the API instead of being cached. */
const MAX_CACHED_LOGO = 400_000;

function readCache(): TenantBrand | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null') as TenantBrand | null;
    return c?.businessId && c.name ? c : null;
  } catch {
    return null;
  }
}

let current: TenantBrand | null = typeof window === 'undefined' ? null : readCache();
const listeners = new Set<() => void>();

function set(next: TenantBrand | null) {
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage full: the logo is still shown this session.
  }
  listeners.forEach((l) => l());
  void applyWindowTitle();
}

/** The business this till belongs to; null = NYT's own look. */
export const getTenantBrand = (): TenantBrand | null => current;

/** Name for printed receipts and titles. */
export const brandName = (): string => current?.name || PLATFORM.company;

export function useTenantBrand(): TenantBrand | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null,
  );
}

const logoUrl = (businessId: string, version: string) =>
  `${API_BASE_URL}/public/brand/${businessId}/logo?v=${encodeURIComponent(version)}`;

async function fetchLogo(businessId: string, version: string): Promise<string> {
  const url = logoUrl(businessId, version);
  try {
    const res = await fetch(url);
    if (!res.ok) return url;
    const blob = await res.blob();
    if (blob.size > MAX_CACHED_LOGO) return url;
    return await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(typeof r.result === 'string' ? r.result : url);
      r.onerror = () => resolve(url);
      r.readAsDataURL(blob);
    });
  } catch {
    return url;
  }
}

let inflight: Promise<void> | null = null;

/**
 * Ask the API which business this till belongs to. Called at start-up, after
 * setting the device up, and after signing in or out. Offline: keep what's showing.
 */
export function refreshTenantBrand(): Promise<void> {
  inflight ??= (async () => {
    try {
      if (!getDeviceToken() && !getSessionUser()) {
        set(null);
        return;
      }
      const res = await api.get('/branding');
      const d = res?.data?.data as
        | { business: { id: string; name: string }; brand: { logo_version: string | null } }
        | null
        | undefined;
      if (!d?.business?.id) {
        set(null);
        return;
      }
      const version = d.brand?.logo_version ?? null;
      const prev = current;
      let logoSrc: string | null = null;
      if (version) {
        // Same logo as last time and already cached: don't download it again.
        const reusable =
          prev?.businessId === d.business.id &&
          prev.logoVersion === version &&
          prev.logoSrc?.startsWith('data:');
        logoSrc = reusable ? prev!.logoSrc : await fetchLogo(d.business.id, version);
      }
      set({ businessId: d.business.id, name: d.business.name, logoVersion: version, logoSrc });
    } catch (e) {
      const status = (e as { response?: { status?: number } })?.response?.status;
      if (status === 401 || status === 403) set(null);
      // Anything else (offline, server down): keep the cached look.
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Forget the business (the device was un-enrolled). */
export function clearTenantBrand() {
  set(null);
}

/** The desktop window's title follows the business. */
async function applyWindowTitle() {
  const title = current ? `${current.name} · ${PLATFORM.product}` : PLATFORM.full;
  if (typeof document !== 'undefined') document.title = title;
  try {
    if (!('__TAURI_INTERNALS__' in window)) return;
    await getCurrentWindow().setTitle(title);
  } catch {
    // Mobile or not allowed: the document title is enough.
  }
}

if (typeof window !== 'undefined') void applyWindowTitle();
