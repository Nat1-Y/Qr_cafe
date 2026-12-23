"use client";

import { useEffect, useState } from "react";

import { toast } from "@/lib/i18n/toast";
import { CheckIcon, Loader2, MonitorSmartphoneIcon, PrinterIcon, type IconType } from "@/components/icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { friendlyError } from "@/lib/errors";
import { Screens, type ScreenMode } from "@/lib/screens";
import { cn } from "@/lib/utils";

const CHOICES: Array<{ mode: ScreenMode; icon: IconType; title: string; note: string }> = [
  { mode: "printer", icon: PrinterIcon, title: "Printer only", note: "Every kitchen and bar gets a printed ticket (as before)." },
  {
    mode: "tablet",
    icon: MonitorSmartphoneIcon,
    title: "Printer + tablet",
    note: "The owner puts some sections on a tablet in Settings → Order tablets. Sections on no tablet still print.",
  },
];

/**
 * Platform admin only: "Printer only" or "Printer + tablet". With tablets on,
 * each menu section the owner puts on a tablet stops printing on the till;
 * every other section still prints, so one place can mix both.
 */
export function OrderScreenCard({ businessId }: { businessId: string }) {
  const [mode, setMode] = useState<ScreenMode | null>(null);
  const [saving, setSaving] = useState<ScreenMode | null>(null);

  useEffect(() => {
    let here = true;
    Screens.mode(businessId)
      .then((m) => here && setMode(m))
      .catch((e) => here && toast.error(friendlyError(e)));
    return () => {
      here = false;
    };
  }, [businessId]);

  async function choose(next: ScreenMode) {
    if (next === mode || saving) return;
    setSaving(next);
    try {
      setMode(await Screens.setMode(businessId, next));
      toast.success(next === "tablet" ? "This business uses printers and tablets" : "This business uses printers only");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Where orders go</CardTitle>
        <CardDescription>How the kitchen and bar get each order.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {CHOICES.map((c) => {
          const on = mode === c.mode;
          return (
            <button
              key={c.mode}
              type="button"
              aria-pressed={on}
              disabled={mode === null || saving !== null}
              onClick={() => void choose(c.mode)}
              className={cn(
                "flex items-start gap-3 rounded-2xl p-4 text-left transition-colors disabled:cursor-wait",
                on ? "bg-primary text-primary-foreground" : "bg-muted/60 hover:bg-muted",
              )}>
              <c.icon className="mt-0.5 size-6 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold">{c.title}</span>
                <span className={cn("block text-sm", on ? "text-primary-foreground/85" : "text-muted-foreground")}>{c.note}</span>
              </span>
              {saving === c.mode ? <Loader2 className="size-5 animate-spin" /> : on ? <CheckIcon className="size-5" /> : null}
            </button>
          );
        })}
      </CardContent>
    </Card>
  );
}
