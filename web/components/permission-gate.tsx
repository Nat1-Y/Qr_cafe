"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import { Loader2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useIsClient } from "@/hooks/use-is-client";
import { getToken, tokenRole } from "@/lib/api";
import { getUser } from "@/lib/auth";
import { signInPath } from "@/lib/business-link";
import { windowPerson } from "@/lib/person";
import {
  fetchMyPermissions,
  isAllAccessRole,
  landingRoute,
  onPermissionsChange,
  pageAccess,
  permissionsLoaded,
  permissionsVersion,
} from "@/lib/permissions";

/**
 * Guards every dashboard page. A page is drawn only AFTER we know this person
 * may open it; until then there is just a quiet spinner. (It used to draw the
 * page first and move people away later, so a storekeeper saw the orders and
 * the money for a second or two.) The server checks every request too, and
 * proxy.ts sends each role to its own page before anything is drawn.
 */
export function PermissionGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isClient = useIsClient();
  // Draw again when permissions arrive, or someone signs in or out.
  useSyncExternalStore(onPermissionsChange, permissionsVersion, () => 0);
  const [failed, setFailed] = useState(false);

  // Draw again when this window comes back to the front (see otherPerson).
  const [, setSeen] = useState(0);
  // A tablet shared by several people: this window is one person's own app,
  // but someone else has signed in since (in their own app). Never show their
  // pages here; this person types their PIN again.
  const mine = isClient ? windowPerson() : null;
  const otherPerson = !!mine && isClient && !!getToken() && getUser()?.id !== mine;
  // The role lives in the sign-in cookie, which only the browser reads.
  const signedIn = isClient && !!getToken() && !otherPerson;
  const role = signedIn ? (tokenRole() ?? getUser()?.role) : undefined;
  const access = signedIn ? pageAccess(role, pathname) : "wait";

  const load = useCallback(() => {
    setFailed(false);
    void fetchMyPermissions().then(() => setFailed(!permissionsLoaded()));
  }, []);

  // Keep the permissions fresh: on every page change and whenever the person
  // comes back to this tab, so the owner's changes on the Roles page work
  // without signing out. Owners don't have any to load.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (signedIn && !isAllAccessRole(role)) load();
  }, [signedIn, role, load, pathname]);

  useEffect(() => {
    if (!signedIn || isAllAccessRole(role)) return;
    const again = () => {
      if (document.visibilityState === "visible") void fetchMyPermissions();
    };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [signedIn, role]);

  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible") setSeen((n) => n + 1);
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, []);

  useEffect(() => {
    if (!isClient) return;
    // A person's own app (shared tablet) that is not signed in: their PIN.
    if (mine && (otherPerson || !signedIn)) {
      router.replace(`/branch/pin?p=${mine}`);
      return;
    }
    if (!signedIn) {
      router.replace(signInPath());
      return;
    }
    if (access !== "no" && access !== "denied") return;
    if (access === "denied") toast.error("You can't open that page. Ask your manager.");
    router.replace(landingRoute(role));
  }, [isClient, otherPerson, mine, signedIn, access, role, pathname, router]);

  if (access === "yes") return <>{children}</>;

  if (access === "wait" && signedIn && failed) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-center">
        <p className="text-base font-medium text-foreground">No internet. Check the connection and try again.</p>
        <Button size="lg" onClick={load}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div role="status" aria-label="Loading" className="flex min-h-[50vh] items-center justify-center">
      <Loader2 className="size-7 animate-spin text-primary" />
    </div>
  );
}
