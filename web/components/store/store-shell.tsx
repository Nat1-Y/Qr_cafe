"use client";

import { useMemo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { can } from "@/lib/permissions";
import { useIsClient } from "@/hooks/use-is-client";
import {
  inventorySection,
  locationsSection,
  manageSection,
  manageTools,
  storeOverview,
  type StoreLink,
} from "./store-theme";

const allowed = (l: StoreLink) => !l.resource || can(l.resource, "read");

/** The Store sections and tools this person may open. */
export function useStoreLinks() {
  const isClient = useIsClient();
  return useMemo(() => {
    if (!isClient) return null;
    const tools = manageTools.filter(allowed);
    const sections = [inventorySection, locationsSection].filter(allowed);
    if (tools.length > 0) sections.push(manageSection);
    return { sections, tools };
  }, [isClient]);
}

function Pill({ link, active, small }: { link: StoreLink; active: boolean; small?: boolean }) {
  return (
    <Link
      href={link.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex shrink-0 items-center gap-2 rounded-full font-semibold whitespace-nowrap outline-none",
        "transition-[background-color,color,box-shadow,filter] duration-200 focus-visible:ring-4 focus-visible:ring-ring",
        small ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm",
        active
          ? cn(link.tone.bold, "text-white shadow-soft")
          : cn(link.tone.tile, link.tone.ink, "hover:brightness-95"),
      )}>
      <link.icon className={small ? "size-3.5" : "size-4"} />
      {link.title}
    </Link>
  );
}

/** Coloured tabs on top of every Store page, then the page itself. */
export function StoreShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const links = useStoreLinks();

  const on = (href: string) => pathname === href || pathname.startsWith(href + "/");
  const tool = links?.tools.find((t) => on(t.href));
  const inManage = on(manageSection.href) || !!tool;

  return (
    <div className="space-y-6">
      <nav aria-label="Store" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {links && (
          <>
            <Pill link={storeOverview} active={pathname === storeOverview.href} />
            {links.sections.map((s) => (
              <Pill
                key={s.key}
                link={s}
                active={s === manageSection ? inManage : pathname === s.href}
              />
            ))}
          </>
        )}
      </nav>

      {links && inManage && links.tools.length > 0 && (
        <nav aria-label="Store management" className="-mx-1 -mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
          {links.tools.map((t) => (
            <Pill key={t.key} link={t} active={t === tool} small />
          ))}
        </nav>
      )}

      {children}
    </div>
  );
}
