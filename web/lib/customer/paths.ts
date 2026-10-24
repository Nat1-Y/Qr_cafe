/** True for the guest ordering app (`/c/<café code>`, and old `/t/<table code>` cards). */
export function isGuestPath(pathname: string | null | undefined): boolean {
  return pathname != null && (pathname.startsWith("/c/") || pathname.startsWith("/t/"));
}
