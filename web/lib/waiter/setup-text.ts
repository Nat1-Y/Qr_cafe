// A phone's branch set-up as one short text, safe in a cookie or after a # in
// an address: <token>.<business id>.<branch id>. Used in the browser and by
// app/waiter.webmanifest/route.ts on the server.

const ID = "[0-9a-fA-F-]{36}";
const SETUP = new RegExp(`^([0-9a-f]{64})\\.(${ID})\\.(${ID})$`);

export function setupToText(s: { token: string; businessId: string; branchId: string }): string {
  return `${s.token}.${s.businessId}.${s.branchId}`;
}

export function setupFromText(text: string | null | undefined) {
  const m = SETUP.exec(text ?? "");
  if (!m) return null;
  return { token: m[1], businessId: m[2], branchId: m[3], deviceName: null, enrolledAt: new Date().toISOString() };
}
