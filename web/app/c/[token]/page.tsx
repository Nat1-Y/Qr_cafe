import { CustomerApp } from "@/components/customer/CustomerApp";
import type { PublicInfo } from "@/lib/customer/types";
import { withLogoSrc } from "@/lib/customer/api";
import { SERVER_API, isWellFormedToken } from "@/lib/customer/server";
import { GuestBrandStyle } from "@/components/customer/GuestBrand";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The welcome screen's info (café, tables, open/closed), fetched here so it's
 * in the first HTML — the guest sees "Which table are you at?" before any
 * JavaScript runs. Cached for 30s per café. On any failure the client app
 * fetches it itself.
 */
async function loadInfo(token: string): Promise<{ info: PublicInfo | null; broken: boolean }> {
  if (!isWellFormedToken(token)) return { info: null, broken: true };
  try {
    const res = await fetch(`${SERVER_API}/public/c/${encodeURIComponent(token)}/info`, {
      next: { revalidate: 30 },
      signal: AbortSignal.timeout(2500),
    });
    if (res.status === 404) return { info: null, broken: true };
    if (!res.ok) return { info: null, broken: false };
    const body = (await res.json()) as { data?: PublicInfo };
    return { info: body.data ? withLogoSrc(token, body.data) : null, broken: false };
  } catch {
    return { info: null, broken: false };
  }
}

export default async function GuestOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ table?: string | string[] }>;
}) {
  const [{ token }, { table }] = await Promise.all([params, searchParams]);
  const { info, broken } = await loadInfo(token);
  const tableId = typeof table === "string" && UUID.test(table) ? table : null;
  return (
    <>
      <GuestBrandStyle color={info?.cafe.brand_color ?? null} />
      <CustomerApp token={token} initialInfo={info} initialBroken={broken} initialTableId={tableId} />
    </>
  );
}
