import type { Metadata } from "next";
import { PinSignIn } from "@/components/auth/pin-sign-in";

type Props = { searchParams: Promise<{ [key: string]: string | string[] | undefined }> };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/**
 * Opened from a person's own address (?p=<id>&n=<name>): its install file is
 * only theirs, so several people can each put their own icon on one tablet.
 */
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = await searchParams;
  const id = one(q.p);
  const meta: Metadata = { robots: { index: false, follow: false } };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return meta;
  const name = one(q.n).slice(0, 60);
  // A Tablet person: the order tablet's own orange icon.
  const tablet = one(q.k) === "tablet";
  return {
    ...meta,
    manifest: `/person.webmanifest?p=${id}${name ? `&n=${encodeURIComponent(name)}` : ""}${tablet ? "&k=tablet" : ""}`,
    ...(tablet
      ? {
          icons: { apple: "/icons/tablet-apple-touch-icon.png", icon: "/icons/tablet-icon-192.png" },
          appleWebApp: { capable: true, statusBarStyle: "default" as const, title: name.split(" ")[0] || "Orders" },
        }
      : {}),
  };
}

/** A staff member's own phone: opened by their sign-in QR code, then PIN only. */
export default function PinSignInPage() {
  return <PinSignIn />;
}
