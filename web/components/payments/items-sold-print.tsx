"use client";

import { useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { Loader2, PrinterIcon, SmartphoneIcon } from "@/components/icons";
import { PrinterChoice } from "@/components/printer-choice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { friendlyError } from "@/lib/errors";
import { formatETB } from "@/lib/format";
import { printPaper } from "@/lib/request-print";
import { RequestPrints, type PrintSetup } from "@/lib/resources";
import type { SoldReport } from "@/lib/shared/paper";

type Pick = { device_id: string; printer: string } | null;
const same = (a: Pick, b: Pick) => a?.device_id === b?.device_id && a?.printer === b?.printer;

/**
 * Owner: print items sold as the page shows it, on one of the café's own
 * printers (any till's). The last printer is remembered. Only a café with no
 * till printer yet gets the print window of this phone or computer.
 */
export function ItemsSoldPrint({ report, unpaid, disabled }: {
  report: SoldReport;
  /** Nothing is paid yet: the paper lists what is not paid. */
  unpaid?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [setup, setSetup] = useState<PrintSetup | null>(null);
  const [pick, setPick] = useState<Pick>(null);
  const [busy, setBusy] = useState(false);

  async function show() {
    setOpen(true);
    setSetup(null);
    try {
      const s = await RequestPrints.setup();
      // A printer the till no longer has can't be picked.
      const last = s.picks.sold ?? null;
      const there = !!last && s.tills.some((d) => d.id === last.device_id && d.printers.includes(last.printer));
      const till = s.tills.find((d) => d.on && d.printers.length) ?? s.tills.find((d) => d.printers.length);
      setPick(there ? last : till ? { device_id: till.id, printer: till.printers[0] } : null);
      setSetup(s);
    } catch (e) {
      setOpen(false);
      toast.error(friendlyError(e));
    }
  }

  async function print() {
    if (!setup) return;
    setBusy(true);
    try {
      if (!same(pick, setup.picks.sold ?? null)) setSetup(await RequestPrints.save("sold", pick));
      const r = await RequestPrints.sold(report);
      if (r.paper) printPaper(r.paper);
      else if (r.till_on) toast.success("Sent to the printer");
      else toast.success("The till is off. The paper comes out when it is on.");
      setOpen(false);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const printers = (setup?.tills ?? []).flatMap((till) => till.printers.map((name) => ({ till, name })));
  const empty = report.sections.length === 0;

  return (
    <>
      <Button size="sm" onClick={show} disabled={disabled}>
        <PrinterIcon />
        Print
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Print items sold</DialogTitle>
            <DialogDescription>
              {unpaid ? "Nothing is paid yet. The paper shows what is not paid." : "Only paid items, like the cashier's paper."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1 rounded-2xl bg-muted/40 p-4">
            <p data-no-translate className="text-lg font-bold">{report.period}</p>
            <p data-no-translate className="font-semibold text-muted-foreground">{report.filter}</p>
            {empty ? (
              <p className="font-semibold">Nothing was sold in these days.</p>
            ) : (
              <p className="flex flex-wrap gap-x-5 text-lg font-bold tabular-nums">
                <span>{t("How many")}: {report.qty.toLocaleString()}</span>
                <span className="text-success">{formatETB(report.money)}</span>
              </p>
            )}
          </div>

          {!setup ? (
            <Skeleton className="h-40 rounded-2xl" />
          ) : (
            <div className="space-y-2">
              <p className="font-bold">Where should it print?</p>
              <div role="radiogroup" aria-label={t("Where should it print?")} className="space-y-2">
                {printers.map(({ till, name }) => (
                  <PrinterChoice
                    key={`${till.id}:${name}`}
                    on={same(pick, { device_id: till.id, printer: name })}
                    busy={false}
                    disabled={busy}
                    onClick={() => setPick({ device_id: till.id, printer: name })}
                    icon={<PrinterIcon className="size-5" />}>
                    <span data-no-translate className="block font-semibold break-words">{name}</span>
                    <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <span className={`size-2 rounded-full ${till.on ? "bg-[#13875c]" : "bg-[#c23a5b]"}`} />
                      <span data-no-translate>{till.name ?? t("Till")}</span>
                      <span>{till.on ? "On" : "Off"}</span>
                    </span>
                  </PrinterChoice>
                ))}
                {printers.length === 0 && (
                  <PrinterChoice
                    on={!pick}
                    busy={false}
                    disabled={busy}
                    onClick={() => setPick(null)}
                    icon={<SmartphoneIcon className="size-5" />}>
                    <span className="block font-semibold">This phone or computer</span>
                    <span className="block text-sm text-muted-foreground">The print window opens. Pick any printer there.</span>
                  </PrinterChoice>
                )}
              </div>
              {printers.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No printers yet. Open the newest till app on the computer that has the printer, sign in, then open this page again.
                </p>
              )}
            </div>
          )}

          {/* Stays in sight under a long list of printers, and says why when it can't print. */}
          <DialogFooter>
            <Button size="lg" className="w-full" onClick={print} disabled={!setup || busy || empty}>
              {busy ? <Loader2 className="animate-spin" /> : <PrinterIcon />}
              {empty ? "Nothing to print. Pick other days." : "Print"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
