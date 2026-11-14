import type { Metadata } from "next";

import { AdminSignIn } from "@/components/auth/admin-sign-in";

export const metadata: Metadata = {
  title: { absolute: "Platform admin · QR Café" },
  robots: { index: false, follow: false },
};

/** The platform admin's own sign-in. Not linked from anywhere. */
export default function AdminPage() {
  return <AdminSignIn />;
}
