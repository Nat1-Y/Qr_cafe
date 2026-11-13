import Image from "next/image";

import { cn } from "@/lib/utils";

// The café's round badge (public/brand/). Source art: public/brand/logo-original.jpg.
export default function Logo({ className }: { className?: string }) {
  return (
    <Image
      src="/brand/logo-256.png"
      alt="Logo"
      width={256}
      height={256}
      priority
      className={cn("size-9 shrink-0 rounded-full object-contain ring-1 ring-black/10", className)}
    />
  );
}
