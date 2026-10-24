/** True for the guest pages: ordering (`/c/<café code>`, old `/t/<table code>` cards) and paying (`/pay/…`). */
export function isGuestPath(pathname: string | null | undefined): boolean {
  return pathname != null && (pathname.startsWith("/c/") || pathname.startsWith("/t/") || pathname.startsWith("/pay/"));
}
