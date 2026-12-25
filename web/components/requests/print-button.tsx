"use client";

import { useState } from "react";

import { toast } from "@/lib/i18n/toast";
import { Loader2Icon, PrinterIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/errors";
import { printPaper } from "@/lib/request-print";
import { RequestPrints, type PrintAsk } from "@/lib/resources";
import { cn } from "@/lib/utils";

/**
 * One tap prints. The paper comes out on the printer the owner picked
 * (Settings → Request printing); with none picked, the print window opens.
 */
export function PrintButton({ ask, label = "Print", className }: { ask: PrintAsk; label?: string; className?: string }) {
  const [busy, setBusy] = useState(false);

  async function print() {
    setBusy(true);
    try {
      const r = await RequestPrints.print(ask);
      if (r.paper) printPaper(r.paper);
      else if (r.till_on) toast.success("Sent to the printer");
      else toast.success("The till is off. The paper comes out when it is on.");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button type="button" size="sm" variant="outline" className={cn("bg-white", className)} disabled={busy} onClick={print}>
      {busy ? <Loader2Icon className="animate-spin" /> : <PrinterIcon />}
      {label}
    </Button>
  );
}
