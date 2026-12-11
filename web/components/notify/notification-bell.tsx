"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BellIcon, CheckIcon, SettingsIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { timeAgo } from "@/lib/staff/qr-live";
import { useNotifications, type AppNotification } from "@/lib/notify/use-notifications";
import {
  announce,
  canSpeak,
  canVibrate,
  getAlertPrefs,
  onAlertPrefs,
  setAlertPrefs,
  type AlertPrefs,
} from "@/lib/notify/alert-sound";

const KIND_DOT: Record<string, string> = {
  buying: "bg-primary",
  housekeeping: "bg-emerald-500",
  transfer: "bg-red-500",
  profit: "bg-amber-500",
  debts: "bg-rose-500",
  fine: "bg-orange-500",
};

/** Sound, voice and vibrate switches for this device. */
function AlertSettings() {
  const [prefs, setPrefs] = useState<AlertPrefs>(() => getAlertPrefs());
  useEffect(() => onAlertPrefs(setPrefs), []);
  const row = (key: keyof AlertPrefs, label: string, hint: string, available = true) => (
    <label className={cn("flex items-center justify-between gap-3 py-2", !available && "opacity-50")}>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{available ? hint : "This device can't do this."}</span>
      </span>
      <Switch checked={prefs[key] && available} disabled={!available} onCheckedChange={(v) => setAlertPrefs({ [key]: v })} />
    </label>
  );
  return (
    <div className="space-y-1 px-4 pb-3">
      {row("sound", "Sound", "Play a short ring.")}
      {row("voice", "Read out loud", "Say the alert in words.", canSpeak())}
      {row("vibrate", "Vibrate", "Shake the phone.", canVibrate())}
      <Button variant="secondary" size="sm" className="mt-1 w-full" onClick={() => announce("This is how a new alert sounds.")}>
        Try it
      </Button>
    </div>
  );
}

/**
 * The bell: the signed-in person's alerts, with a count of the ones not read.
 * New alerts ring, speak and vibrate, and show a short message at the bottom.
 * `canOpenLinks` is off in the cashier and waiter apps (dashboard links don't
 * open there).
 */
export function NotificationBell({
  bearer,
  canOpenLinks = true,
  className,
}: {
  bearer: string | null;
  canOpenLinks?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const openOne = useCallback(
    (n: AppNotification, markRead: (ids?: string[]) => Promise<void>) => {
      void markRead([n.id]);
      if (canOpenLinks && n.link) {
        setOpen(false);
        router.push(n.link);
      }
    },
    [canOpenLinks, router],
  );

  const onNew = useCallback(
    (n: AppNotification) => {
      toast(n.title, {
        description: n.body ?? undefined,
        duration: n.kind === "transfer" ? 15000 : 8000,
        action: canOpenLinks && n.link ? { label: "Open", onClick: () => router.push(n.link as string) } : undefined,
      });
    },
    [canOpenLinks, router],
  );

  const { items, unread, markRead } = useNotifications(bearer, onNew);
  if (!bearer) return null;

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setShowSettings(false);
      }}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn("relative rounded-full", className)}
          aria-label={unread ? `Alerts: ${unread} not read` : "Alerts"}>
          <BellIcon className="size-5" />
          {unread > 0 ? (
            <span className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-semibold text-white">
              {unread > 39 ? "40+" : unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
          <p className="font-semibold">Alerts</p>
          <div className="flex items-center gap-1">
            {unread > 0 && !showSettings ? (
              <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-xs" onClick={() => void markRead()}>
                <CheckIcon className="size-4" /> Mark all as read
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={showSettings ? "Back to alerts" : "Sound and vibrate settings"}
              onClick={() => setShowSettings((v) => !v)}>
              <SettingsIcon className="size-4" />
            </Button>
          </div>
        </div>
        {showSettings ? (
          <AlertSettings />
        ) : items.length === 0 ? (
          <p className="px-4 pt-2 pb-6 text-center text-sm text-muted-foreground">No alerts yet.</p>
        ) : (
          <ul className="max-h-[60vh] overflow-y-auto pb-2">
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => openOne(n, markRead)}
                  className={cn(
                    "flex w-full gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/60",
                    !n.read && "bg-primary/5",
                  )}>
                  <span
                    className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-muted-foreground/30" : (KIND_DOT[n.kind] ?? "bg-primary"))}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm", !n.read && "font-semibold")}>{n.title}</span>
                    {n.body ? <span className="mt-0.5 line-clamp-3 block text-xs text-muted-foreground">{n.body}</span> : null}
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">{timeAgo(n.created_at)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
