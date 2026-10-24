import { SERVER_API, isWellFormedToken } from "@/lib/customer/server";

/**
 * The café's logo for the guest page, relayed from the API so the page can
 * use a same-origin address: it then works in the first server-rendered HTML
 * and from any phone, whatever address the API itself has.
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isWellFormedToken(token)) return new Response(null, { status: 404 });
  const version = new URL(req.url).searchParams.get("v");
  try {
    const res = await fetch(
      `${SERVER_API}/public/c/${encodeURIComponent(token)}/logo${version ? `?v=${encodeURIComponent(version)}` : ""}`,
      { cache: "no-store", signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return new Response(null, { status: res.status === 404 ? 404 : 502 });
    return new Response(res.body, {
      headers: {
        "Content-Type": res.headers.get("content-type") ?? "image/png",
        "Cache-Control": res.headers.get("cache-control") ?? "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
