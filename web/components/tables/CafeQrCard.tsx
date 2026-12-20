"use client";

import { t } from "@/lib/i18n";
import { useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "@/lib/i18n/toast";
import { AlertTriangleIcon, DownloadIcon, ExternalLinkIcon, PrinterIcon, QrCodeIcon, RefreshCwIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { QrOrdering } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cafeGuestUrl, pointsAtLocalhost, type CafeQr } from "@/lib/qr";

/** Real colour values for exported files (files can't read CSS variables). */
function paperColors(): { fg: string; bg: string } {
  const css = getComputedStyle(document.documentElement);
  return {
    fg: css.getPropertyValue("--paper-foreground").trim() || "black",
    bg: css.getPropertyValue("--paper").trim() || "white",
  };
}

function download(name: string, href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * The café's one guest QR code: the same code goes on every table. Guests
 * scan it, choose their table on their phone, and order.
 */
export function CafeQrCard({
  cafeName,
  qr,
  onChanged,
}: {
  cafeName: string;
  qr: CafeQr | null;
  onChanged: (qr: CafeQr) => void;
}) {
  const svgWrap = useRef<HTMLDivElement>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const url = qr?.token ? cafeGuestUrl(qr.token) : null;
  const fileBase = `${cafeName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "cafe"}-qr`;

  /** The on-screen code as standalone SVG markup, with real paper colours. */
  const svgMarkup = (): string | null => {
    const svg = svgWrap.current?.querySelector("svg");
    if (!svg) return null;
    const { fg, bg } = paperColors();
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.querySelector("title")?.remove();
    clone.querySelectorAll("path").forEach((p, i) => p.setAttribute("fill", i === 0 ? bg : fg));
    return new XMLSerializer().serializeToString(clone);
  };

  const downloadSvg = () => {
    const markup = svgMarkup();
    if (!markup) return;
    const href = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
    download(`${fileBase}.svg`, href);
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };

  // Rasterise the SVG at print resolution so the PNG stays sharp.
  const downloadPng = () => {
    const markup = svgMarkup();
    if (!markup) return;
    const img = new Image();
    img.onload = () => {
      const size = 1024;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, size, size);
      download(`${fileBase}.png`, canvas.toDataURL("image/png"));
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  };

  const makeNew = async () => {
    setBusy(true);
    try {
      const fresh = await QrOrdering.newCode();
      toast.success("New QR code made. Print it and replace the old cards.");
      setConfirmNew(false);
      onChanged(fresh);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't make a new QR code. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <QrCodeIcon className="size-5 text-muted-foreground" /> Your café&apos;s QR code
        </CardTitle>
        <CardDescription>
          One code for every table. Guests scan it, choose their table on their phone, and order.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {pointsAtLocalhost() ? (
          <p className="flex gap-2 rounded-card bg-warning-soft p-3 text-sm text-warning">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            This code only works on this computer, so phones can&apos;t open it. Open the dashboard with your Wi-Fi or web address before you print.
          </p>
        ) : null}

        <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start sm:gap-6">
          <div ref={svgWrap} className="shrink-0 rounded-card bg-paper p-4 shadow-pop">
            {url ? (
              <QRCodeSVG
                value={url}
                size={200}
                level="M"
                marginSize={1}
                bgColor="var(--paper)"
                fgColor="var(--paper-foreground)"
                title={t("QR code for {cafeName}", { cafeName })}
              />
            ) : (
              <Skeleton className="size-[200px]" />
            )}
          </div>
          <div className="w-full min-w-0 space-y-3">
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="flex items-start gap-1.5 text-sm break-all text-primary underline-offset-4 hover:underline">
                <ExternalLinkIcon className="mt-0.5 size-3.5 shrink-0" />
                {url}
              </a>
            ) : null}
            <Button className="w-full" asChild>
              <a href="/dashboard/print-cards" target="_blank" rel="noreferrer">
                <PrinterIcon /> Print table cards
              </a>
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={downloadPng} disabled={!url}>
                <DownloadIcon /> PNG
              </Button>
              <Button variant="outline" onClick={downloadSvg} disabled={!url}>
                <DownloadIcon /> SVG
              </Button>
            </div>
          </div>
        </div>

        {confirmNew ? (
          <div className="space-y-3 rounded-card bg-destructive-soft p-4">
            <p className="text-sm font-medium text-destructive">
              Every printed copy of the current code will stop working straight away, on every table. You&apos;ll need
              to print and put out the new one.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setConfirmNew(false)} disabled={busy}>
                Keep the current code
              </Button>
              <Button onClick={() => void makeNew()} disabled={busy}>
                Make a new QR code
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" onClick={() => setConfirmNew(true)} disabled={!url}>
            <RefreshCwIcon /> Make a new QR code
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
