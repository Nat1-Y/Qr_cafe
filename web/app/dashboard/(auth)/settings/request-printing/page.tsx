"use client";

import { useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import {
  AlertCircleIcon,
  ChevronDownIcon,
  ClipboardCheckIcon,
  Loader2,
  PrinterIcon,
  ShoppingCartIcon,
  StoreIcon,
  TruckIcon,
  XIcon,
} from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { PrinterChoice } from "@/components/printer-choice";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { tones } from "@/components/layout/sidebar/nav-data";
import { friendlyError } from "@/lib/errors";
import { RequestPrints, type PrintKind, type PrintPick, type PrintSetup } from "@/lib/resources";
import { cn } from "@/lib/utils";

// Owner: Settings → Request printing. Item requests: tap a store, then its
// printer. The other papers have one printer each. The printers are the ones
// the tills of this branch have.

const PAPERS = [
  { kind: "purchase", title: "Purchase requests", what: "Each new purchase request comes out by itself.", icon: ShoppingCartIcon, tone: tones.lilac },
  { kind: "lists", title: "History and item lists", what: "Comes out when someone taps Print list.", icon: ClipboardCheckIcon, tone: tones.mint },
] as const;

export default function RequestPrintingPage() {
  const [setup, setSetup] = useState<PrintSetup | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [openStore, setOpenStore] = useState<string | null>(null);

  useEffect(() => {
    RequestPrints.setup()
      .then(setSetup)
      .catch((e) => toast.error(friendlyError(e)));
  }, []);

  async function pick(kind: PrintKind, choice: PrintPick | null, key: string, storeId?: string) {
    setSaving(key);
    try {
      setSetup(await RequestPrints.save(kind, choice, storeId));
      toast.success("Saved");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(null);
    }
  }

  async function test(kind: PrintKind, storeId?: string) {
    setSaving(`${storeId ?? kind}:test`);
    try {
      const r = await RequestPrints.test(kind, storeId);
      toast.success(r.till_on ? "Sent to the printer" : "The till is off. The paper comes out when it is on.");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(null);
    }
  }

  const printers = (setup?.tills ?? []).flatMap((d) => d.printers.map((name) => ({ till: d, name })));

  // The printers to tap for one paper, or for one store's item requests.
  function choices(kind: PrintKind, title: string, now: PrintPick | null, storeId?: string) {
    const id = storeId ?? kind;
    // A picked printer the till no longer has still shows, so it can be seen and changed.
    const gone = now && !printers.some((x) => x.till.id === now.device_id && x.name === now.printer);
    return (
      <div className="space-y-4">
        <div role="radiogroup" aria-label={title} className="space-y-2">
          {printers.map(({ till, name }) => {
            const key = `${id}:${till.id}:${name}`;
            return (
              <PrinterChoice
                key={key}
                on={now?.device_id === till.id && now.printer === name}
                busy={saving === key}
                disabled={!!saving}
                onClick={() => pick(kind, { device_id: till.id, printer: name }, key, storeId)}
                icon={<PrinterIcon className="size-5" />}>
                <span data-no-translate className="block font-semibold break-words">{name}</span>
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <span className={cn("size-2 rounded-full", till.on ? "bg-[#13875c]" : "bg-[#c23a5b]")} />
                  <span data-no-translate>{till.name ?? t("Till")}</span>
                  <span>{till.on ? "On" : "Off"}</span>
                </span>
              </PrinterChoice>
            );
          })}
          <PrinterChoice
            on={!now}
            busy={saving === `${id}:none`}
            disabled={!!saving}
            onClick={() => pick(kind, null, `${id}:none`, storeId)}
            icon={<XIcon className="size-5" />}>
            <span className="block font-semibold">No printer</span>
          </PrinterChoice>
        </div>

        {gone && (
          <p className="text-sm font-medium text-[#a3304d]">
            {t("The till can't find {printer}. Turn it on, or pick another one.", { printer: now.printer })}
          </p>
        )}
        {now && (
          <Button variant="outline" disabled={!!saving} onClick={() => test(kind, storeId)}>
            {saving === `${id}:test` ? <Loader2 className="animate-spin" /> : <PrinterIcon />}
            Print a test paper
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Request printing" description="Tap the printer each paper comes out on." />

      {!setup ? (
        <>
          <Skeleton className="h-56 rounded-card" />
          <Skeleton className="h-56 rounded-card" />
        </>
      ) : (
        <>
          {printers.length === 0 && (
            <p className="flex items-start gap-3 rounded-card bg-[#fdf1d6] p-4 text-sm font-medium text-[#a46800]">
              <AlertCircleIcon className="mt-0.5 size-5 shrink-0" />
              <span>No printers yet. Open the newest till app on the computer that has the printer, sign in, then open this page again.</span>
            </p>
          )}
          {setup.stuck > 0 && (
            <p className="flex items-start gap-3 rounded-card bg-[#fdebef] p-4 text-sm font-medium text-[#a3304d]">
              <AlertCircleIcon className="mt-0.5 size-5 shrink-0" />
              <span>
                {t("Papers waiting: {n}. Check that the till is open, and the printer is on and has paper.", { n: setup.stuck })}
              </span>
            </p>
          )}

          <section className="space-y-4 rounded-card bg-card p-5 shadow-soft">
            <div className="flex items-center gap-4">
              <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl text-white", tones.sky.bold)}>
                <TruckIcon className="size-6" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold">Item requests</h2>
                <p className="text-sm text-muted-foreground">Each store has its own printer. The paper comes out at the store that gives the items.</p>
              </div>
            </div>
            {setup.stores.length === 0 && <p className="text-sm text-muted-foreground">No stores yet.</p>}
            <div className="space-y-2">
              {setup.stores.map((s) => {
                const open = openStore === s.id;
                return (
                  <div key={s.id} className="rounded-2xl bg-muted/40">
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenStore(open ? null : s.id)}
                      className="flex w-full items-center gap-4 rounded-2xl p-4 text-left outline-none transition hover:bg-muted focus-visible:ring-4 focus-visible:ring-ring">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-card text-muted-foreground">
                        <StoreIcon className="size-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span data-no-translate className="block font-semibold break-words">{s.name}</span>
                        {s.pick ? (
                          <span className="flex items-center gap-1.5 text-sm font-medium text-[#13875c]">
                            <PrinterIcon className="size-4 shrink-0" />
                            <span data-no-translate className="min-w-0 break-words">{s.pick.printer}</span>
                          </span>
                        ) : (
                          <span className="block text-sm text-muted-foreground">No printer</span>
                        )}
                      </span>
                      <ChevronDownIcon className={cn("size-5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
                    </button>
                    {open && <div className="rounded-2xl bg-card p-2 pb-4">{choices("item", s.name, s.pick, s.id)}</div>}
                  </div>
                );
              })}
            </div>
          </section>

          {PAPERS.map((p) => (
            <section key={p.kind} className="space-y-4 rounded-card bg-card p-5 shadow-soft">
              <div className="flex items-center gap-4">
                <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl text-white", p.tone.bold)}>
                  <p.icon className="size-6" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-semibold">{p.title}</h2>
                  <p className="text-sm text-muted-foreground">{p.what}</p>
                </div>
              </div>
              {choices(p.kind, p.title, setup.picks[p.kind])}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
