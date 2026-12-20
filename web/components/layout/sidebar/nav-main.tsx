"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronRight } from "@/components/icons";
import { getToken } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useIsClient } from "@/hooks/use-is-client";
import { onPermissionsChange, permissionsVersion } from "@/lib/permissions";
import { getUser } from "@/lib/auth";
import { StoreRequests } from "@/lib/resources";
import { fbCheckOn, onFbCheckChange, setFbCheckOn } from "@/lib/purchase-steps";

import { isOn, visibleNav, type NavArea, type NavLink, type VisibleNav } from "./nav-data";

// The side menu: Home on top, then one quiet row per area (Daily work, Menu,
// Stock…). An area opens to show its pages; the one you are in opens by itself.

/** The link the page belongs to: the longest href that matches. */
function currentHref(pathname: string, links: NavLink[]) {
  let best = "";
  for (const l of links) if (isOn(pathname, l.href) && l.href.length > best.length) best = l.href;
  return best;
}

function PlainLink({ link, active }: { link: NavLink; active: boolean }) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={active} tooltip={link.title} asChild>
        <Link href={link.href}>
          {link.icon && <link.icon />}
          <span>{link.title}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function AreaRow({ area, active }: { area: NavArea; active: string }) {
  const { isMobile } = useSidebar();
  const inside = area.items.some((i) => i.href === active);
  const [open, setOpen] = useState(inside);

  // Moving to a page in this area opens it.
  const [wasInside, setWasInside] = useState(inside);
  if (inside !== wasInside) {
    setWasInside(inside);
    if (inside) setOpen(true);
  }

  // An area with one page is just a link.
  if (area.items.length === 1) {
    const only = area.items[0];
    return <PlainLink link={{ ...only, title: area.title, icon: area.icon }} active={inside} />;
  }

  const icon = (
    <span
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-full transition-colors",
        area.tone.tile,
        area.tone.ink,
        "group-data-[collapsible=icon]:size-8",
      )}>
      <area.icon className="size-4!" />
    </span>
  );

  return (
    <SidebarMenuItem>
      {/* Folded side menu: the area is a round icon that opens a small list. */}
      <div className="hidden group-data-[collapsible=icon]:block">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton tooltip={area.title} isActive={inside}>
              <area.icon />
              <span>{area.title}</span>
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side={isMobile ? "bottom" : "right"} align="start" className="min-w-52">
            <DropdownMenuLabel>{area.title}</DropdownMenuLabel>
            {area.items.map((item) => (
              <DropdownMenuItem asChild key={item.href}>
                <Link href={item.href}>{item.title}</Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Collapsible
        open={open}
        onOpenChange={setOpen}
        className="group/collapsible block group-data-[collapsible=icon]:hidden">
        <CollapsibleTrigger asChild>
          <SidebarMenuButton className="h-11 gap-3 pl-2">
            {icon}
            <span className={cn("flex-1", inside && "text-sidebar-accent-foreground")}>{area.title}</span>
            <ChevronRight className="size-3.5! text-sidebar-muted transition-transform duration-300 group-data-[state=open]/collapsible:rotate-90" />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
          <SidebarMenuSub className="mt-0.5 mb-1.5 ml-5.5 border-l-0 pl-3">
            {area.items.map((item) => (
              <SidebarMenuSubItem key={item.href}>
                <SidebarMenuSubButton isActive={item.href === active} asChild>
                  <Link href={item.href}>
                    <span>{item.title}</span>
                  </Link>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
    </SidebarMenuItem>
  );
}

export function NavMain() {
  const pathname = usePathname();
  // Roles come from the sign-in cookie, so read them after the first paint.
  const isClient = useIsClient();
  // Drawn again when the permissions change, so the menu never shows old links.
  const version = useSyncExternalStore(onPermissionsChange, permissionsVersion, () => 0);
  // The F&B manager's "Purchases to check" link follows the business's switch.
  const fbCheck = useSyncExternalStore(onFbCheckChange, fbCheckOn, () => false);
  useEffect(() => {
    if (!isClient || !getToken() || getUser()?.role !== "fb_manager") return;
    StoreRequests.summary()
      .then((s) => setFbCheckOn(!!s?.fb_check))
      .catch(() => {});
  }, [isClient]);
  const nav = useMemo<VisibleNav | null>(
    () => (isClient && getToken() ? visibleNav() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isClient, version, fbCheck],
  );

  const active = useMemo(() => {
    if (!nav) return "";
    const links =
      nav.kind === "platform" ? nav.links : [...nav.top, ...nav.menuAreas.flatMap((a) => a.items)];
    return currentHref(pathname, links);
  }, [nav, pathname]);

  if (!nav) return null;

  return (
    <SidebarGroup className="pt-1">
      <SidebarGroupContent>
        <SidebarMenu className="gap-1">
          {nav.kind === "platform"
            ? nav.links.map((l) => <PlainLink key={l.href} link={l} active={l.href === active} />)
            : (
              <>
                {nav.top.map((l) => (
                  <PlainLink key={l.href} link={l} active={l.href === active} />
                ))}
                {nav.top.length > 0 && <li aria-hidden className="h-2" />}
                {nav.menuAreas.map((a) => (
                  <AreaRow key={a.title} area={a} active={active} />
                ))}
              </>
            )}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
