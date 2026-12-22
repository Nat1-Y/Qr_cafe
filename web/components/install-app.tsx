"use client";

import { useEffect, useSyncExternalStore } from "react";
import { CheckCircle, DownloadIcon, UploadIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { askToInstall, installState, onInstallChange, readyToInstall, type InstallState } from "@/lib/install-app";
import { cn } from "@/lib/utils";

const serverState = (): InstallState => "app";

/**
 * "Install app" for a page opened in the browser. Android Chrome: one big
 * button, then Chrome asks "Install?" once. iPhone: the Share → Add to Home
 * Screen steps (Apple allows no button). Opened from the app icon: nothing.
 */
export function InstallApp({ className }: { className?: string }) {
  const state = useSyncExternalStore(onInstallChange, installState, serverState);

  useEffect(() => {
    if (installState() !== "app") readyToInstall();
  }, []);

  if (state === "app") return null;

  if (state === "installed") {
    return (
      <p role="status" className={cn("flex items-center gap-2 text-sm font-medium text-success", className)}>
        <CheckCircle className="size-5" />
        Done. Open the app from your Home screen.
      </p>
    );
  }

  if (state === "ask") {
    return (
      <div className={cn("flex w-full max-w-xs flex-col items-center gap-2 text-center", className)}>
        <Button size="lg" className="h-14 w-full rounded-full text-base" onClick={() => void askToInstall()}>
          <DownloadIcon className="size-5" />
          Install app
        </Button>
        <p className="text-xs text-muted-foreground">Then it opens from your Home screen, like any app.</p>
      </div>
    );
  }

  return (
    <p className={cn("flex max-w-xs items-start gap-2 text-center text-xs text-muted-foreground", className)}>
      {state === "iphone" ? (
        <>
          <UploadIcon className="mt-0.5 size-4 shrink-0" />
          <span>Put the app on your Home screen: tap Share, then “Add to Home Screen”.</span>
        </>
      ) : (
        <span>Put the app on your Home screen: browser menu ⋮, then “Install app” or “Add to Home screen”.</span>
      )}
    </p>
  );
}
