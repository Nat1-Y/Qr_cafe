import { redirect } from "next/navigation";

// Store locations moved under the Store.
export default function OldStoreLocationsPage() {
  redirect("/dashboard/store/locations");
}
