"use client";

import { useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import {
  AlertCircleIcon,
  CheckIcon,
  ClipboardCheckIcon,
  Loader2,
  PrinterIcon,
  ShoppingCartIcon,
  TruckIcon,
  XIcon,
} from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { tones } from "@/components/layout/sidebar/nav-data";
import { friendlyError } from "@/lib/errors";
import { RequestPrints, type PrintKind, type PrintSetup } from "@/lib/resources";
import { cn } from "@/lib/utils";

// Owner: Settings → Request printing. For each kind of paper, tap the printer
// it comes out on. The printers are the ones the tills of this branch have.

const PAPERS = [
  { kind: "item", title: "Item requests", what: "Each new item request comes out by itself.", icon: TruckIcon, tone: tones.sky },
  { kind: "purchase", title: "Purchase requests", what: "Each new purchase request comes out by itself.", icon: ShoppingCartIcon, tone: tones.lilac },
  { kind: "lists", title: "History and item lists", what: "Comes out when someone taps Print list.", icon: ClipboardCheckIcon, tone: tones.mint },
] as const;

function Choice({ on, busy, disabled, onClick, icon, children }: {
  on: boolean;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-4 rounded-2xl p-4 text-left outline-none transition focus-visible:ring-4 focus-visible:ring-ring",
        on ? "bg-success/10" : "bg-muted/40 hover:bg-muted",
      )}>
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-card text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1">{children}</span>
      {busy ? (
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      ) : (
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", on ? "bg-[#13875c] text-white" : "bg-card text-transparent")}>
          <CheckIcon className="size-5" />
        </span>
      )}
    </button>
  );
}

export default function RequestPrintingPage() {
  const [setup, setSetup] = useState<PrintSetup | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    RequestPrints.setup()
      .then(setSetup)
      .catch((e) => toast.error(friendlyError(e)));
  }, []);

  async function pick(kind: PrintKind, choice: { device_id: string; printer: string } | null, key: string) {
    setSaving(key);
    try {
      setSetup(await RequestPrints.save(kind, choice));
      toast.success("Saved");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(null);
    }
  }

  async function test(kind: PrintKind) {
    setSaving(`${kind}:test`);
    try {
      const r = await RequestPrints.test(kind);
      toast.success(r.till_on ? "Sent to the printer" : "The till is off. The paper comes out when it is on.");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(null);
    }
  }

  const printers = (setup?.tills ?? []).flatMap((d) => d.printers.map((name) => ({ till: d, name })));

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

          {PAPERS.map((p) => {
            const now = setup.picks[p.kind];
            // A picked printer the till no longer has still shows, so it can be seen and changed.
            const gone = now && !printers.some((x) => x.till.id === now.device_id && x.name === now.printer);
            return (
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

                <div role="radiogroup" aria-label={p.title} className="space-y-2">
                  {printers.map(({ till, name }) => {
                    const key = `${p.kind}:${till.id}:${name}`;
                    return (
                      <Choice
                        key={key}
                        on={now?.device_id === till.id && now.printer === name}
                        busy={saving === key}
                        disabled={!!saving}
                        onClick={() => pick(p.kind, { device_id: till.id, printer: name }, key)}
                        icon={<PrinterIcon className="size-5" />}>
                        <span data-no-translate className="block font-semibold break-words">{name}</span>
                        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                          <span className={cn("size-2 rounded-full", till.on ? "bg-[#13875c]" : "bg-[#c23a5b]")} />
                          <span data-no-translate>{till.name ?? t("Till")}</span>
                          <span>{till.on ? "On" : "Off"}</span>
                        </span>
                      </Choice>
                    );
                  })}
                  <Choice
                    on={!now}
                    busy={saving === `${p.kind}:none`}
                    disabled={!!saving}
                    onClick={() => pick(p.kind, null, `${p.kind}:none`)}
                    icon={<XIcon className="size-5" />}>
                    <span className="block font-semibold">No printer</span>
                  </Choice>
                </div>

                {gone && (
                  <p className="text-sm font-medium text-[#a3304d]">
                    {t("The till can't find {printer}. Turn it on, or pick another one.", { printer: now.printer })}
                  </p>
                )}
                {now && (
                  <Button variant="outline" disabled={!!saving} onClick={() => test(p.kind)}>
                    {saving === `${p.kind}:test` ? <Loader2 className="animate-spin" /> : <PrinterIcon />}
                    Print a test paper
                  </Button>
                )}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
