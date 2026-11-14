"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { AlertTriangleIcon, PrinterIcon, ScanLineIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { QrOrdering, Tables } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cafeGuestUrl, guestLogoUrl, pointsAtLocalhost, type QrSettingsResponse, type QrTable } from "@/lib/qr";
import { useTenantBrand } from "@/components/brand/tenant-brand";
import { PlatformMark } from "@/components/brand/wordmark";
import { PLATFORM } from "@/lib/brand";

const MAX_COPIES = 100;

/**
 * A6 table cards (105 × 148 mm), one per printed page, all with the café's
 * one QR code: its logo and name, the code, and "Scan · Choose your table ·
 * Order" in English and Amharic. Print as many as you have tables; cut along the page edge.
 */
export function PrintCards() {
  const [url, setUrl] = useState<string | null>(null);
  const [cafe, setCafe] = useState("");
  const [cafeLogo, setLogo] = useState<string | null>(null);
  // The café's own logo, else its business's brand logo.
  const tenant = useTenantBrand();
  const logo = cafeLogo ?? tenant?.logoSrc ?? null;
  const [copies, setCopies] = useState(1);
  const [error, setError] = useState<string | null>(null);
  // Only the browser knows its own address, so this is decided after load
  // (deciding it while rendering would differ from the prebuilt page).
  const [localOnly, setLocalOnly] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([QrOrdering.get() as Promise<QrSettingsResponse>, Tables.list() as Promise<QrTable[]>])
      .then(([qr, tables]) => {
        if (!alive) return;
        setLocalOnly(pointsAtLocalhost());
        setCafe(qr.settings.displayName || qr.branch.name);
        setLogo(qr.logo && qr.cafe_qr.token ? guestLogoUrl(qr.cafe_qr.token, qr.logo.version) : null);
        setUrl(qr.cafe_qr.token ? cafeGuestUrl(qr.cafe_qr.token) : null);
        // One card per table guests can choose, by default.
        setCopies(Math.min(MAX_COPIES, Math.max(1, tables.filter((t) => t.qr_enabled).length)));
      })
      .catch((e: unknown) => alive && setError(friendlyError(e, "Couldn't load your café's QR code. Please try again.")));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="min-h-dvh bg-muted print:bg-paper">
      <style>{`
        @page { size: A6 portrait; margin: 0; }
        @media print {
          html, body { background: var(--paper) !important; }
          .qr-card { break-after: page; box-shadow: none !important; border: 0 !important; margin: 0 !important; }
          .qr-card:last-child { break-after: auto; }
        }
      `}</style>

      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-border bg-card px-6 py-4 print:hidden">
        <div className="min-w-0 flex-1">
          <h1 className="text-section text-foreground">Table QR cards</h1>
          <p className="text-sm text-muted-foreground">The same code on every table · A6, one per page</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-foreground">
          Cards
          <Input
            type="number"
            min={1}
            max={MAX_COPIES}
            value={copies}
            onChange={(e) => setCopies(Math.min(MAX_COPIES, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
            className="w-20"
          />
        </label>
        <Button onClick={() => window.print()} disabled={!url}>
          <PrinterIcon /> Print
        </Button>
      </div>

      {localOnly ? (
        <p className="mx-6 mt-4 flex gap-2 rounded-card bg-warning-soft p-3 text-sm text-warning print:hidden">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
          This code only works on this computer, so phones can&apos;t open it. Open the dashboard with your Wi-Fi or web address before you print.
        </p>
      ) : null}
      {error ? <p className="m-6 text-destructive">{error}</p> : null}

      <div className="flex flex-wrap justify-center gap-6 p-6 print:block print:p-0">
        {!url && !error ? <Skeleton className="h-[148mm] w-[105mm] rounded-card" /> : null}
        {url
          ? Array.from({ length: copies }, (_, i) => (
              <section
                key={i}
                className="qr-card flex h-[148mm] w-[105mm] flex-col items-center justify-between overflow-hidden rounded-card border border-border bg-paper p-[8mm] text-paper-foreground shadow-pop [print-color-adjust:exact]">
                <header className="w-full text-center">
                  {logo ? (
                    // eslint-disable-next-line @next/next/no-img-element -- printed as-is
                    <img src={logo} alt="" className="mx-auto mb-[2mm] size-[14mm] rounded-full object-contain" />
                  ) : null}
                  <p className="truncate text-[16pt] font-semibold">{cafe}</p>
                  <div aria-hidden className="mx-auto mt-[2mm] h-[1.2mm] w-[18mm] rounded-full bg-primary" />
                </header>

                <div className="flex flex-col items-center gap-[3mm]">
                  <QRCodeSVG
                    value={url}
                    size={260}
                    level="M"
                    marginSize={0}
                    bgColor="var(--paper)"
                    fgColor="var(--paper-foreground)"
                    style={{ width: "64mm", height: "64mm" }}
                  />
                  <p className="flex items-center gap-[2mm] text-[18pt] leading-none font-bold">
                    <ScanLineIcon className="size-[6mm]" aria-hidden /> Scan to order
                  </p>
                  <p lang="am" className="text-[14pt] leading-none font-semibold">ለማዘዝ ይቃኙ</p>
                </div>

                <footer className="w-full text-center">
                  <p className="text-[11pt] font-semibold">1 Scan · 2 Choose your table · 3 Order</p>
                  <p lang="am" className="mt-[1mm] text-[10pt]">1 ይቃኙ · 2 ጠረጴዛዎን ይምረጡ · 3 ይዘዙ</p>
                  <p className="mt-[2mm] text-[8.5pt] opacity-70">Point your phone camera at the code · No app needed</p>
                  <p className="mt-[2.5mm] flex items-center justify-center gap-[1.5mm] text-[7pt] opacity-60">
                    Powered by <PlatformMark className="h-[2.2mm]" /> {PLATFORM.company} · {PLATFORM.websiteLabel}
                  </p>
                </footer>
              </section>
            ))
          : null}
      </div>
    </div>
  );
}
