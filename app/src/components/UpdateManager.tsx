import { t } from "@/i18n";
import { useEffect, useRef } from 'react';
import { Download, RefreshCw, Sparkles } from "@/components/icons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useAppUpdater } from '@/hooks/useAppUpdater';
import { PLATFORM } from '@/lib/tenant-brand';

/**
 * Mounted once globally (see App.tsx). Silently checks for a new desktop
 * release shortly after launch and, if one is found, prompts the user to
 * install it. The manual "Check for updates" control lives in the settings
 * page (AppUpdateSettings) and uses its own hook instance.
 */
export default function UpdateManager() {
  const { status, update, percent, error, isDesktop, check, install, dismiss } =
    useAppUpdater();
  const checkedRef = useRef(false);

  useEffect(() => {
    if (!isDesktop || checkedRef.current) return;
    checkedRef.current = true;
    // Delay slightly so startup work (DB hydrate, sync bootstrap) isn't
    // competing with the network check. `silent` keeps failures quiet.
    const timer = window.setTimeout(() => void check(true), 4000);
    return () => window.clearTimeout(timer);
  }, [isDesktop, check]);

  const open =
    status === 'available' ||
    status === 'downloading' ||
    status === 'ready' ||
    (status === 'error' && update !== null);

  const busy = status === 'downloading' || status === 'ready';

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !busy && dismiss()}>
      <DialogContent className="overflow-hidden sm:max-w-md [&>button:hover]:bg-white/15 [&>button:hover]:text-white [&>button]:text-white/80">
        <div
          className="-mx-6 -mt-6 mb-1 flex items-center gap-3.5 px-6 py-5 text-white"
          style={{ background: `linear-gradient(135deg, ${PLATFORM.navy} 0%, #0a3f86 55%, ${PLATFORM.blue} 100%)` }}
        >
          <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-white p-1.5 shadow-md">
            <img src={PLATFORM.logo} alt={PLATFORM.company} draggable={false} className="h-full w-full object-contain" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/70">{PLATFORM.company}</p>
            <p className="text-lg font-bold">{t("{product} update", { product: PLATFORM.product })}</p>
          </div>
        </div>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5" style={{ color: PLATFORM.blue }} />
            New version ready
          </DialogTitle>
          <DialogDescription>
            {update
              ? `Version ${update.version} is ready. You have ${update.currentVersion}.`
              : 'A new version is ready.'}
          </DialogDescription>
        </DialogHeader>

        {update?.notes ? (
          <div className="max-h-40 overflow-y-auto rounded-md border border-border bg-muted/40 p-3 text-xs whitespace-pre-wrap text-muted-foreground">
            {update.notes}
          </div>
        ) : null}

        {status === 'downloading' || status === 'ready' ? (
          <div className="space-y-2">
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${percent ?? (status === 'ready' ? 100 : 10)}%`,
                  background: `linear-gradient(90deg, ${PLATFORM.navy}, ${PLATFORM.blue})`,
                }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {status === 'ready'
                ? 'Done. Starting again…'
                : percent !== null
                  ? `Downloading… ${percent}%`
                  : 'Downloading…'}
            </p>
          </div>
        ) : null}

        {status === 'error' && error ? (
          <p className="text-xs text-destructive">{t("Update didn't finish: {error}", { error })}</p>
        ) : null}

        <DialogFooter>
          {!busy ? (
            <Button variant="outline" onClick={dismiss}>
              Later
            </Button>
          ) : null}
          <Button onClick={() => void install()} disabled={busy} style={{ background: PLATFORM.blue }}>
            {status === 'error' ? (
              <>
                <RefreshCw /> Try again
              </>
            ) : busy ? (
              <>
                <RefreshCw className="animate-spin" /> Installing…
              </>
            ) : (
              <>
                <Download /> Install and start again
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
