import { useEffect } from "react";
import { t } from "@/i18n";
import toast from "@/i18n/toast";
import { api } from "@/infrastructure/api/http-client";
import { hasOrderBeenPrintedHere, recordOrderPrintedHere } from "@/infrastructure/printing/printed-registry";
import { orderSocket } from "@/infrastructure/realtime/order-socket";
import { getDeviceToken } from "@/shared/utils/deviceToken";
import { isTauriRuntime, printReceiptImage } from "@/utils/receipt/thermal-printer";
import { requestPaperBlocks } from "@/utils/receipt/request-paper";
import type { Paper } from "@/lib/shared/paper";

/**
 * Papers for item and purchase requests. The owner picks one of this till's
 * printers on the web (Settings → Request printing); this till tells the
 * server which printers it has, takes the papers waiting for it, and prints
 * them. Any signed-in person will do: the server gives each paper out once.
 */
const ASK_EVERY = 15_000;
/** Look for new printers this often. */
const PRINTERS_EVERY = 5 * 60_000;

type Waiting = { id: string; printer: string; paper: Paper };

async function printerNames(): Promise<string[]> {
  const { list_thermal_printers } = await import("tauri-plugin-thermal-printer");
  const raw = ((await list_thermal_printers()) as any[]) || [];
  return raw.map((p) => (typeof p === "string" ? p : p?.name || p?.printer || "")).filter(Boolean);
}

export function useRequestPapers(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !isTauriRuntime()) return;
    let stopped = false;
    let busy = false;
    let again = false;
    let told = "";
    let lookedAt = 0;
    let lastToast = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tellPrinters = async () => {
      if (Date.now() - lookedAt < PRINTERS_EVERY) return;
      const names = await printerNames();
      const key = JSON.stringify(names);
      if (key !== told) await api.put("/request-prints/till/printers", { printers: names });
      told = key;
      lookedAt = Date.now();
    };

    const printOne = async (w: Waiting) => {
      const key = `paper:${w.id}`;
      let ok = true;
      let error = "";
      // Already out, only the answer got lost: say so, don't print twice.
      if (!hasOrderBeenPrintedHere(key)) {
        try {
          await printReceiptImage(w.printer, requestPaperBlocks(w.paper));
          recordOrderPrintedHere(key);
          toast.success(w.paper.sold ? "Items sold printed" : "Request printed", { duration: 2000 });
        } catch (e: any) {
          ok = false;
          error = String(e?.message ?? e ?? "");
          console.error("[Request paper] did not print:", e);
          if (Date.now() - lastToast > 30_000) {
            lastToast = Date.now();
            toast.error(
              w.paper.sold
                ? t("Items sold didn't print. Check the printer {printer} is on and has paper.", { printer: w.printer })
                : t("A request didn't print. Check the printer {printer} is on and has paper.", { printer: w.printer }),
              { duration: 4000 },
            );
          }
        }
      }
      await api.post(`/request-prints/till/${w.id}`, { ok, error });
    };

    const run = async () => {
      if (stopped || !getDeviceToken() || navigator.onLine === false) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        do {
          again = false;
          const res = await api.post("/request-prints/till/take", {});
          const papers: Waiting[] = res?.data?.data?.papers ?? [];
          for (const w of papers) {
            // One lost answer must not hold up the next paper.
            await printOne(w).catch(() => {});
          }
          if (papers.length) again = true;
        } while (again && !stopped);
      } catch {
        // No internet, or a server without this yet: the next round tries again.
      } finally {
        busy = false;
      }
    };

    const tick = async () => {
      await tellPrinters().catch(() => {});
      await run();
      if (!stopped) timer = setTimeout(tick, ASK_EVERY);
    };
    void tick();
    const off = orderSocket.subscribeRequestPaper(() => void run());

    return () => {
      stopped = true;
      clearTimeout(timer);
      off();
    };
  }, [enabled]);
}
