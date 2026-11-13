/**
 * True when a guest paid this themselves by phone from the QR menu
 * (Telebirr, CBE Birr, Chapa, online test). No cashier took that money, so
 * cashier screens leave it out; the owner sees it under Customer payments.
 *
 * The server tags new rows with meta.channel = "guest". Older rows have no
 * tag, but they have no cashier and the server wrote "Paid online (...)".
 * Keep in step with GUEST_PAYMENT_SQL in backend payment.service.ts.
 */
export function isGuestOnlinePayment(p: any): boolean {
  if (!p) return false;
  let meta = p.meta;
  if (typeof meta === "string") {
    try {
      meta = JSON.parse(meta);
    } catch {
      meta = null;
    }
  }
  if (meta?.channel === "guest") return true;
  return p.processed_by == null && /^Paid online\b/.test(String(p.description ?? ""));
}
