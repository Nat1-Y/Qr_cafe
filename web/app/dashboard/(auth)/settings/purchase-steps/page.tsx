"use client";

import { useEffect, useState } from "react";

import { toast } from "@/lib/i18n/toast";
import { AlertCircleIcon, CheckIcon, Loader2 } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { StoreRequests, type PurchaseMode, type PurchaseSteps } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// Owner: Settings → Purchase steps. Pick one of three ways:
//   normal      storekeeper asks → owner OK → purchaser buys → store receives
//   workflow_a  storekeeper asks → owner prices → purchaser ticks one by one →
//               owner checks the buying → F&B measures → owner's final OK → store
//   direct      storekeeper asks → owner OK → the items are in the store at once
// Requests already sent keep the steps they started with.

type Step = { who: string; what: string };

const WAYS: { mode: PurchaseMode; title: string; short: string; steps: Step[] }[] = [
  {
    mode: "direct",
    title: "No purchaser",
    short: "Your OK puts the items in the store at once.",
    steps: [
      { who: "Storekeeper", what: "Sends a purchase request." },
      { who: "You", what: "Approve. The items go into that store at once." },
    ],
  },
  {
    mode: "normal",
    title: "With a purchaser",
    short: "The purchaser buys, the storekeeper receives.",
    steps: [
      { who: "Storekeeper", what: "Sends a purchase request." },
      { who: "You", what: "Approve." },
      { who: "Purchaser", what: "Buys the items and taps Bought." },
      { who: "Storekeeper", what: "Taps Receive. The items go into the store." },
    ],
  },
  {
    mode: "workflow_a",
    title: "Workflow A",
    short: "You price each item, the purchaser ticks what was bought.",
    steps: [
      { who: "Storekeeper", what: "Sends a purchase request." },
      { who: "You", what: "Type the price for one of each item. The system adds up the total." },
      { who: "Purchaser", what: "Goes to the market and ticks each item when it is bought." },
      { who: "You", what: "See what was spent and what money is still with the purchaser." },
      { who: "F&B manager", what: "Measures what came." },
      { who: "You", what: "Give the final OK. The items go into the store at once." },
    ],
  },
];

export default function PurchaseStepsPage() {
  const [steps, setSteps] = useState<PurchaseSteps | null>(null);
  const [saving, setSaving] = useState<PurchaseMode | null>(null);

  useEffect(() => {
    StoreRequests.steps()
      .then(setSteps)
      .catch((e) => toast.error(friendlyError(e)));
  }, []);

  async function pick(mode: PurchaseMode) {
    if (saving || steps?.mode === mode) return;
    setSaving(mode);
    try {
      setSteps(await StoreRequests.setSteps(mode));
      toast.success("Saved");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(null);
    }
  }

  const mode = steps?.mode ?? "normal";
  const chosen = WAYS.find((w) => w.mode === mode)!;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Purchase steps" description="How a purchase request goes from the storekeeper to the store." />

      {!steps ? (
        <Skeleton className="h-48 rounded-card" />
      ) : (
        <div role="radiogroup" aria-label="Purchase steps" className="space-y-3">
          {WAYS.map((w) => {
            const on = w.mode === mode;
            return (
              <button
                key={w.mode}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={!!saving}
                onClick={() => pick(w.mode)}
                className={cn(
                  "flex w-full items-center gap-4 rounded-card p-5 text-left shadow-sm transition",
                  on ? "bg-success/10" : "bg-card hover:bg-muted/50",
                )}>
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full",
                    on ? "bg-[#13875c] text-white" : "bg-muted text-transparent",
                  )}>
                  <CheckIcon className="size-5" />
                </span>
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="block text-lg font-semibold">{w.title}</span>
                  <span className="block text-sm text-muted-foreground">{w.short}</span>
                </span>
                {saving === w.mode && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
              </button>
            );
          })}
        </div>
      )}

      {steps && mode === "workflow_a" && !steps.has_fb_manager && (
        <p className="flex items-start gap-3 rounded-card bg-[#fdf1d6] p-4 text-sm font-medium text-[#a46800]">
          <AlertCircleIcon className="mt-0.5 size-5 shrink-0" />
          There is no F&B manager at this branch. Add one in Staff, or purchases will wait at the F&B step.
        </p>
      )}
      {steps && mode !== "direct" && !steps.has_purchaser && (
        <p className="flex items-start gap-3 rounded-card bg-[#fdf1d6] p-4 text-sm font-medium text-[#a46800]">
          <AlertCircleIcon className="mt-0.5 size-5 shrink-0" />
          There is no purchaser at this branch. Add one in Staff, or pick No purchaser.
        </p>
      )}

      {steps && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">The steps</h2>
          <ol className="space-y-2">
            {chosen.steps.map((s, i) => (
              <li key={i} className="flex items-start gap-4 rounded-card bg-card p-4 shadow-sm">
                <span
                  className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-full text-base font-bold text-white",
                    s.who === "You" ? "bg-[#0b72d0]" : "bg-[#6a4fc9]",
                  )}>
                  {i + 1}
                </span>
                <span className="min-w-0 space-y-0.5">
                  <span className="block font-semibold">{s.who}</span>
                  <span className="block text-sm text-muted-foreground">{s.what}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="text-sm text-muted-foreground">
            {mode === "workflow_a"
              ? "Only you and the purchaser see the money. Requests already sent keep the steps they started with."
              : "Requests already sent keep the steps they started with."}
          </p>
        </section>
      )}
    </div>
  );
}
