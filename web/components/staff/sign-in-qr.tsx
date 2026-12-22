"use client";

import { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "@/lib/i18n/toast";
import { t } from "@/lib/i18n";
import { CopyIcon, Loader2Icon, QrCodeIcon, RefreshCwIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Users } from "@/lib/resources";
import { signInQrUrl } from "@/lib/person";
import { friendlyError } from "@/lib/errors";

/**
 * A person's sign-in QR code. They scan it with their phone's camera, the page
 * opens with their name on it, and they type only their PIN. Each code works
 * once, for 15 minutes; opening this again makes a new one.
 */
export function SignInQrDialog({
  userId,
  userName,
  open,
  onOpenChange,
}: {
  userId: string;
  userName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [link, setLink] = useState<{ url: string; until: number } | null>(null);
  const [problem, setProblem] = useState("");
  const [loading, setLoading] = useState(false);
  const [minutes, setMinutes] = useState(0);

  const make = useCallback(async () => {
    setLoading(true);
    setProblem("");
    setLink(null);
    try {
      const res = await Users.signInCode(userId);
      const until = new Date(res.expires_at).getTime();
      setMinutes(Math.ceil((until - Date.now()) / 60_000));
      setLink({ url: signInQrUrl(res.code, res.app), until });
    } catch (e) {
      setProblem(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    // A fresh code every time the window opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) void make();
  }, [open, make]);

  useEffect(() => {
    if (!open || !link) return;
    const timer = setInterval(
      () => setMinutes(Math.max(0, Math.ceil((link.until - Date.now()) / 60_000))),
      5_000,
    );
    return () => clearInterval(timer);
  }, [open, link]);

  const old = !!link && minutes <= 0;

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link. Scan the QR code instead.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("Sign-in QR — {userName}", { userName })}</DialogTitle>
          <DialogDescription>
            They scan this with their phone&apos;s camera, then type their PIN. That&apos;s all.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-64 flex-col items-center justify-center gap-4 text-center">
          {loading ? (
            <Loader2Icon className="size-7 animate-spin text-muted-foreground" />
          ) : problem ? (
            <p role="alert" className="text-base text-destructive">
              {problem}
            </p>
          ) : old ? (
            <p className="text-base text-muted-foreground">This QR code is too old now. Make a new one.</p>
          ) : link ? (
            <>
              <div className="rounded-3xl bg-white p-4 shadow-soft" data-testid="sign-in-qr" data-url={link.url}>
                <QRCodeSVG value={link.url} size={224} marginSize={1} level="M" />
              </div>
              <p className="text-sm text-muted-foreground">
                {t("Works for one phone, for {minutes} more minutes.", { minutes })}
              </p>
            </>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={make} disabled={loading}>
            <RefreshCwIcon />
            New QR code
          </Button>
          <Button onClick={copy} disabled={!link || old}>
            <CopyIcon />
            Copy link
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "Sign-in QR" button on a staff member's row and page. */
export function SignInQrAction({ userId, userName }: { userId: string; userName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <QrCodeIcon />
        Sign-in QR
      </Button>
      <SignInQrDialog userId={userId} userName={userName} open={open} onOpenChange={setOpen} />
    </>
  );
}
