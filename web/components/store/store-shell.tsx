"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ArrowLeftIcon } from "@/components/icons";
import { getUser } from "@/lib/auth";
import { useIsClient } from "@/hooks/use-is-client";
import { locationsSection } from "./store-theme";

/** Storekeepers only look at their stores; items come in through requests. */
export function useIsStorekeeper() {
  const isClient = useIsClient();
  return isClient && getUser()?.role === "storekeeper";
}

/** Where the small "back" link on top of a Store page goes. */
function backFor(pathname: string, storekeeper: boolean): { href: string; title: string } | null {
  if (pathname === "/dashboard/store") return null;
  if (pathname.startsWith("/dashboard/store/requests")) return { href: "/dashboard/store", title: "Store" };
  if (pathname === "/dashboard/store/day-book") return { href: "/dashboard/store", title: "Store" };
  // Storekeepers open Items sold from their menu.
  if (pathname === "/dashboard/store/sold" && storekeeper) return null;
  if (pathname === locationsSection.href) return storekeeper ? null : { href: "/dashboard/store", title: "Store" };
  return { href: locationsSection.href, title: storekeeper ? "My stores" : "Store locations" };
}

/** Every Store page: a quiet way back, then the page itself. */
export function StoreShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const storekeeper = useIsStorekeeper();
  const back = backFor(pathname, storekeeper);

  return (
    <div className="space-y-5">
      {back && (
        <Link
          href={back.href}
          className="inline-flex h-9 items-center gap-2 rounded-full bg-card px-4 text-sm font-semibold text-muted-foreground shadow-soft outline-none transition-colors hover:text-foreground focus-visible:ring-4 focus-visible:ring-ring">
          <ArrowLeftIcon className="size-4" />
          {back.title}
        </Link>
      )}
      {children}
    </div>
  );
}
