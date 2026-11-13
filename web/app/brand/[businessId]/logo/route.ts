import { SERVER_API } from "@/lib/customer/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A business's logo, relayed from the API so <img> tags use a same-origin
 * address that works from any phone or tablet on the café's network.
 */
export async function GET(req: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  if (!UUID.test(businessId)) return new Response(null, { status: 404 });
  const version = new URL(req.url).searchParams.get("v");
  try {
    const res = await fetch(
      `${SERVER_API}/public/brand/${businessId}/logo${version ? `?v=${encodeURIComponent(version)}` : ""}`,
      { cache: "no-store", signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return new Response(null, { status: res.status === 404 ? 404 : 502 });
    return new Response(res.body, {
      headers: {
        "Content-Type": res.headers.get("content-type") ?? "image/png",
        "Cache-Control": res.headers.get("cache-control") ?? "public, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
