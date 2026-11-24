"use client";

import { QRCodeSVG } from "qrcode.react";
import { CheckCircle2Icon, ExternalLinkIcon, Loader2Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { ConnectLink, LinkKind } from "@/lib/telegram";

const COPY: Record<LinkKind, { title: string; description: string; steps: string[]; button: string }> = {
  person: {
    title: "Connect your Telegram",
    description: "Your own alerts and sales reports, in your private chat with the bot.",
    steps: [
      "Scan the code with your phone's camera, or press “Open Telegram” on the phone where you use Telegram.",
      "Telegram opens the QR Café bot. Press Start.",
      "The bot says “Connected”. That's all.",
    ],
    button: "Open Telegram",
  },
  staff_group: {
    title: "Add the bot to your staff group",
    description: "The staff group gets new QR orders and “Call waiter” requests.",
    steps: [
      "Make a Telegram group with your waiters and cashiers, if you don't have one.",
      "Press “Choose the group” (or scan the code on your phone) and pick that group.",
      "The bot says it is connected. You can change what it sends below.",
    ],
    button: "Choose the group",
  },
  kitchen_group: {
    title: "Add the bot to a kitchen or bar group",
    description: "This group gets what to make, as a backup for the printer.",
    steps: [
      "Make a Telegram group for the kitchen (or the bar), if you don't have one.",
      "Press “Choose the group” (or scan the code on your phone) and pick that group.",
      "Then choose below which sections this group makes, for example only Food.",
    ],
    button: "Choose the group",
  },
};

export function ConnectDialog({
  kind,
  link,
  connected,
  onOpenChange,
}: {
  kind: LinkKind | null;
  link: ConnectLink | null;
  /** The chat showed up: say so, then the parent closes the dialog. */
  connected: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const copy = kind ? COPY[kind] : null;
  return (
    <Dialog open={kind != null} onOpenChange={onOpenChange}>
      <DialogContent>
        {copy ? (
          <>
            <DialogHeader>
              <DialogTitle>{copy.title}</DialogTitle>
              <DialogDescription>{copy.description}</DialogDescription>
            </DialogHeader>

            {connected ? (
              <p role="status" className="flex items-center gap-2 rounded-xl bg-success-soft px-3.5 py-3 text-sm font-medium text-success">
                <CheckCircle2Icon className="size-5 shrink-0" /> Connected. You can close this window.
              </p>
            ) : (
              <>
                <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
                  <div className="shrink-0 rounded-card bg-paper p-3 shadow-pop">
                    {link ? (
                      <QRCodeSVG
                        value={link.url}
                        size={168}
                        level="M"
                        marginSize={1}
                        bgColor="var(--paper)"
                        fgColor="var(--paper-foreground)"
                        title="Telegram link"
                      />
                    ) : (
                      <Skeleton className="size-[168px]" />
                    )}
                  </div>
                  <ol className="list-decimal space-y-2 pl-5 text-sm text-foreground">
                    {copy.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button asChild disabled={!link}>
                    <a href={link?.url ?? "#"} target="_blank" rel="noreferrer">
                      <ExternalLinkIcon /> {copy.button}
                    </a>
                  </Button>
                  <span className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                    <Loader2Icon className="size-4 animate-spin" /> Waiting for Telegram…
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  This link works once and stops working after one hour. Don&rsquo;t share it.
                </p>
              </>
            )}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
