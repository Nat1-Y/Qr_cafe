import { redirect } from "next/navigation";

// Inventory now lives inside each store: Store → Store locations → a store.
export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ place?: string }>;
}) {
  const { place } = await searchParams;
  redirect(place ? `/dashboard/store/locations/${encodeURIComponent(place)}` : "/dashboard/store/locations");
}
