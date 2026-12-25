"use client";

import { useEffect, useMemo, useState } from "react";

import { CoffeeIcon, DownloadIcon, PrinterIcon, UsersIcon, WalletIcon, type IconType } from "@/components/icons";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import { DateFilterBar, type DateRange } from "@/components/date-filter-bar";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { friendlyError } from "@/lib/errors";
import { formatETB } from "@/lib/format";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { Orders } from "@/lib/resources";
import {
  buildSalesReport,
  downloadSalesExcel,
  downloadSalesPdf,
  plain,
  printSalesReport,
  type PartKey,
  type ReportLine,
  type ReportPart,
  type SalesReportData,
} from "@/lib/sales-report";
import { cn } from "@/lib/utils";

// Same colours as REPORT_COLORS in lib/sales-report.ts (Print and PDF).
const LOOK: Record<PartKey, { tone: Tone; icon: IconType }> = {
  paidWith: { tone: tones.mint, icon: WalletIcon },
  waiters: { tone: tones.lilac, icon: UsersIcon },
  items: { tone: tones.peach, icon: CoffeeIcon },
};

/** Long lists open short, with one button for the rest. */
const SHORT = 10;

/**
 * The sales report: total sales, how it was paid, waiters, items sold. One
 * colour for each part, nothing else. Used by Reports and the F&B manager's
 * Z report.
 */
export function SalesReportView({ title, description }: { title: string; description?: string }) {
  const [range, setRange] = useState<DateRange>({});
  const [loaded, setLoaded] = useState<{ key: string; data: SalesReportData } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);

  const from = range.from ?? "";
  const to = range.to ?? "";
  const key = `${from}|${to}|${retry}`;

  useEffect(() => {
    if (!from || !to) return;
    let live = true;
    Orders.zReport({ start_date: from, end_date: to })
      .then((data: SalesReportData) => live && setLoaded({ key, data }))
      .catch((e: unknown) => {
        if (live) setFailed({ key, message: friendlyError(e, "Couldn't load report data. Please try again.") });
      });
    // A newer choice wins over an answer that comes back late.
    return () => {
      live = false;
    };
  }, [from, to, key]);

  // Old numbers stay hidden while the new days load.
  const report = useMemo(
    () => (loaded?.key === key ? buildSalesReport(loaded.data, from, to) : null),
    [loaded, key, from, to],
  );
  const error = failed?.key === key ? failed.message : null;

  const download = async (kind: "pdf" | "excel") => {
    if (!report) return;
    setBusy(true);
    try {
      if (kind === "pdf") await downloadSalesPdf(report, from, to);
      else await downloadSalesExcel(report, from, to);
      toast.success(kind === "pdf" ? "PDF downloaded" : "Excel file downloaded");
    } catch {
      toast.error(
        kind === "pdf"
          ? "Couldn't make the PDF file. Please try again."
          : "Couldn't make the Excel file. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={title}
        description={description}
        action={
          <>
            <Button onClick={() => download("pdf")} disabled={!report || busy}>
              <DownloadIcon />
              PDF
            </Button>
            <Button variant="outline" onClick={() => download("excel")} disabled={!report || busy}>
              <DownloadIcon />
              Excel
            </Button>
            <Button
              variant="outline"
              disabled={!report}
              onClick={() => report && !printSalesReport(report) && toast.error("Allow pop-ups to print.")}>
              <PrinterIcon />
              Print
            </Button>
          </>
        }
      />
      <DateFilterBar inline onChange={setRange} />

      {error ? (
        <div className="space-y-4 rounded-card bg-card px-6 py-12 text-center shadow-soft">
          <p className="text-muted-foreground">{error}</p>
          <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : !report ? (
        <div className="space-y-4">
          <Skeleton className="h-36 rounded-card" />
          <Skeleton className="h-64 rounded-card" />
        </div>
      ) : (
        <div className="space-y-5">
          <section className={cn("rounded-card p-6 text-white shadow-soft sm:p-8", tones.sky.bold)}>
            <p className="text-base font-medium text-white/90">{report.sales.name}</p>
            <p className="mt-1 text-4xl leading-tight font-semibold tabular-nums sm:text-5xl">
              {formatETB(report.sales.money)}
            </p>
            <p className="mt-2 text-white/90">{t("{n} paid orders", { n: report.sales.count })}</p>
          </section>

          <div className="grid gap-3 sm:grid-cols-2">
            <SmallCard line={report.unpaid} />
            <SmallCard line={report.cancelled} />
          </div>

          {report.parts.map((p) => (
            <PartCard key={`${key}|${p.key}`} part={p} />
          ))}
        </div>
      )}
    </div>
  );
}

function SmallCard({ line }: { line: ReportLine }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-card bg-card px-5 py-4 shadow-soft">
      <span className="text-muted-foreground">
        {line.name} ({line.count})
      </span>
      <span className="text-lg font-semibold tabular-nums">{formatETB(line.money)}</span>
    </div>
  );
}

const COLS = "grid grid-cols-[minmax(0,1fr)_4.25rem_5.5rem] items-center gap-2 px-5 sm:grid-cols-[minmax(0,1fr)_7rem_9rem] sm:px-6";

function PartCard({ part }: { part: ReportPart }) {
  const [all, setAll] = useState(false);
  const { tone, icon: Icon } = LOOK[part.key];
  const lines = all ? part.lines : part.lines.slice(0, SHORT);

  return (
    <section className="overflow-hidden rounded-card bg-card shadow-soft">
      <div className={cn(COLS, "py-4 text-white", tone.bold)}>
        <h2 className="flex min-w-0 items-center gap-2.5 text-lg leading-tight font-semibold text-white">
          <Icon className="size-5 shrink-0" />
          <span>{part.title}</span>
        </h2>
        <span className="text-right text-sm leading-tight text-white/90">{part.countHead}</span>
        <span className="text-right text-sm text-white/90">Birr</span>
      </div>

      {part.lines.length === 0 ? (
        <p className="px-6 py-8 text-center text-muted-foreground">No sales in these dates.</p>
      ) : (
        <>
          <ul className="py-1.5">
            {lines.map((l, i) => (
              <li key={`${l.name}|${i}`} className={cn(COLS, "py-2.5 text-base")}>
                <span translate="no" className="font-medium break-words">
                  {l.name}
                </span>
                <span className="text-right text-muted-foreground tabular-nums">{plain(l.count)}</span>
                <span className="text-right font-semibold tabular-nums">{plain(l.money)}</span>
              </li>
            ))}
          </ul>
          {part.lines.length > SHORT && (
            <div className="px-5 pb-4 text-center">
              <Button variant="ghost" onClick={() => setAll((v) => !v)}>
                {all ? t("Show less") : `${t("See all")} (${part.lines.length})`}
              </Button>
            </div>
          )}
          <div className={cn(COLS, "py-3.5 text-base font-semibold", tone.tile)}>
            <span>Total</span>
            <span className="text-right tabular-nums">{plain(part.total.count)}</span>
            <span className="text-right tabular-nums">{plain(part.total.money)}</span>
          </div>
        </>
      )}
    </section>
  );
}
