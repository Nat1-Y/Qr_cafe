import { redirect } from "next/navigation";

// Store management is gone: its tools sit on each store's page now.
export default function OldStoreManagePage() {
  redirect("/dashboard/store/locations");
}
