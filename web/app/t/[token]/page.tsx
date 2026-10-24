import { redirect } from "next/navigation";
import { CustomerApp } from "@/components/customer/CustomerApp";
import { SERVER_API, isWellFormedToken } from "@/lib/customer/server";

/** Where an old per-table card leads now: the café's page, with that table picked. */
async function resolveCard(token: string): Promise<{ cafe_token: string; table_id: string } | null> {
  if (!isWellFormedToken(token)) return null;
  try {
    const res = await fetch(`${SERVER_API}/public/t/${encodeURIComponent(token)}/cafe`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    return ((await res.json()) as { data?: { cafe_token: string; table_id: string } }).data ?? null;
  } catch {
    return null;
  }
}

/**
 * Before each café had one QR code, every table had its own card (/t/<token>).
 * Those cards keep working: they open the café's ordering page with the table
 * already chosen.
 */
export default async function OldTableCard({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const where = await resolveCard(token);
  if (where) redirect(`/c/${encodeURIComponent(where.cafe_token)}?table=${encodeURIComponent(where.table_id)}`);
  return <CustomerApp token="" initialBroken />;
}
