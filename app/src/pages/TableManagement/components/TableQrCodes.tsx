import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { QrCode } from "@/components/icons";
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api as httpApi } from '@/infrastructure/api/http-client';

/**
 * The café's one guest QR code, straight from the server (the token lives
 * there, not in the till's local copy). Guests scan it, choose their table on
 * their phone and order. Viewing only — printing cards and making a new code
 * are in the web dashboard under Settings › QR ordering.
 */
export function TableQrCodes() {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    httpApi
      .get('/settings/qr')
      .then((s) => {
        if (!alive) return;
        const base = (s?.data?.data?.guest_base_url as string | null) ?? null;
        const token = (s?.data?.data?.cafe_qr?.token as string | null) ?? null;
        setUrl(base && token ? `${base}/c/${token}` : null);
        setLoaded(true);
      })
      .catch(() => alive && setError("Couldn't load the QR code. Check the internet connection and try again."));
    return () => {
      alive = false;
    };
  }, [open]);

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <QrCode />
        QR code
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Café QR code</DialogTitle>
            <DialogDescription>
              One code for every table. Guests scan it, choose their table and order. Print table cards or make a new
              code in the web dashboard under Settings › QR ordering.
            </DialogDescription>
          </DialogHeader>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          {!loaded && !error ? <Skeleton className="mx-auto size-60 rounded-card" /> : null}
          {loaded && !url ? (
            <p className="text-sm text-warning">The guest web address is not set yet (GUEST_BASE_URL). Ask your tech person.</p>
          ) : null}
          {url ? (
            <div className="flex flex-col items-center gap-3">
              <div className="rounded-lg bg-paper p-3">
                <QRCodeSVG
                  value={url}
                  size={220}
                  level="M"
                  marginSize={1}
                  bgColor="hsl(var(--paper))"
                  fgColor="hsl(var(--paper-foreground))"
                />
              </div>
              <p className="text-center text-xs break-all text-muted-foreground">{url}</p>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
