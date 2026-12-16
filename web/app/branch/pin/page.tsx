import type { Metadata } from "next";
import { PinSignIn } from "@/components/auth/pin-sign-in";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** A staff member's own phone: opened by their sign-in QR code, then PIN only. */
export default function PinSignInPage() {
  return <PinSignIn />;
}
