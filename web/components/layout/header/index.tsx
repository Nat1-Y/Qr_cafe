"use client";

import { LanguageSwitch } from "@/components/language-switch";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { ArrowLeftIcon, PanelLeftIcon } from "@/components/icons";

import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { BranchSwitcher } from "@/components/layout/branch-switcher";
import { homeLink, isOn, visibleNav } from "@/components/layout/sidebar/nav-data";
import { useIsClient } from "@/hooks/use-is-client";
import { NotificationBell } from "@/components/notify/notification-bell";
import { getToken } from "@/lib/api";

// "Back" to the Home cards, on every page opened from them. People without
// the Home page (and the Home page itself) don't get it.
function BackHome() {
  const pathname = usePathname();
  const isClient = useIsClient();
  if (!isClient || isOn(pathname, homeLink.href)) return null;
  const nav = visibleNav();
  if (nav.kind !== "business" || !nav.top.includes(homeLink)) return null;

  return (
    <Button asChild variant="ghost" size="sm" className="gap-1.5 rounded-full px-3 text-primary hover:text-primary">
      <Link href={homeLink.href} aria-label="Back to Home">
        <ArrowLeftIcon className="size-4" aria-hidden />
        Back
      </Link>
    </Button>
  );
}

// A quiet row above the page, not a bar: sidebar toggle, back, branch, alerts.
export function SiteHeader() {
  const { toggleSidebar } = useSidebar();
  const isClient = useIsClient();

  return (
    <header className="sticky top-0 z-30 flex h-(--header-height) shrink-0 items-center gap-2 px-4 md:px-10">
      <Button onClick={toggleSidebar} size="icon" variant="ghost" className="-ml-2" aria-label="Open or close the side menu">
        <PanelLeftIcon />
      </Button>
      <BackHome />
      <BranchSwitcher />
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <LanguageSwitch />
        {isClient ? <NotificationBell bearer={getToken()} /> : null}
      </div>
    </header>
  );
}
