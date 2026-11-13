// The guest-facing QR ordering API lives under /api/public/*. Shared by the
// tenant middleware (no header/JWT tenant for these) and CORS (web origin only).
export const PUBLIC_API_PREFIX = "/api/public/";

export function isPublicUrl(url: string | undefined | null): boolean {
  return typeof url === "string" && url.startsWith(PUBLIC_API_PREFIX);
}

export function isPublicPath(req: { originalUrl?: string; url?: string }): boolean {
  return isPublicUrl(req.originalUrl ?? req.url);
}

/** Allowed browser origins for the public API, from WEB_ORIGIN (comma-separated). */
export function publicAllowedOrigins(): string[] {
  return String(process.env.WEB_ORIGIN || "http://localhost:3000")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

/** True for a private (home/café Wi-Fi) IPv4 address: 10/8, 172.16/12, 192.168/16. */
function isPrivateIPv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (m.slice(1).some((p) => Number(p) > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * May this browser origin call the guest API? Listed in WEB_ORIGIN, or — when
 * WEB_ORIGIN_LAN_PORT is set (a café running the system on its own Wi-Fi) —
 * plain http on that port at any private network address. The PC's Wi-Fi
 * address can change (DHCP); this keeps phones working when it does.
 */
export function isAllowedPublicOrigin(origin: string | undefined | null): boolean {
  if (!origin) return false;
  const clean = origin.replace(/\/+$/, "");
  if (publicAllowedOrigins().includes(clean)) return true;
  const lanPort = String(process.env.WEB_ORIGIN_LAN_PORT || "").trim();
  if (!lanPort) return false;
  try {
    const u = new URL(clean);
    return u.protocol === "http:" && u.port === lanPort && isPrivateIPv4(u.hostname);
  } catch {
    return false;
  }
}
