"use client";

import { useEffect, useState } from "react";

import { toast } from "@/lib/i18n/toast";
import { AlertCircleIcon, Loader2 } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { StoreRequests, type PurchaseSteps } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// Owner: Settings → Purchase steps. One switch: Workflow A.
//   on   storekeeper asks → owner prices → purchaser ticks one by one →
//        owner checks the buying → F&B measures → owner's final OK → store
//   off  the steps as before
// Requests already sent keep the steps they started with.

const STEPS: { who: string; what: string }[] = [
  { who: "Storekeeper", what: "Sends a purchase request." },
  {
    who: "You",
    what: "Type the price for one of each item. The system adds up the total.",
  },
  {
    who: "Purchaser",
    what: "Goes to the market and ticks each item when it is bought.",
  },
  {
    who: "You",
    what: "See what was spent and what money is still with the purchaser.",
  },
  { who: "F&B manager", what: "Measures what came." },
  {
    who: "You",
    what: "Give the final OK. The items go into the store at once.",
  },
];

export default function PurchaseStepsPage() {
  const [steps, setSteps] = useState<PurchaseSteps | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    StoreRequests.steps()
      .then(setSteps)
      .catch((e) => toast.error(friendlyError(e)));
  }, []);

  async function flip(on: boolean) {
    setSaving(true);
    try {
      setSteps(await StoreRequests.setSteps(on));
      toast.success(on ? "Workflow A is on." : "Workflow A is off.");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  const on = !!steps?.workflow_a;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Purchase steps" description="How a purchase request goes from the storekeeper to the store." />

      {!steps ? (
        <Skeleton className="h-28 rounded-card" />
      ) : (
        <label
          htmlFor="workflow-a"
          className={cn("flex cursor-pointer items-center gap-4 rounded-card p-5 shadow-sm", on ? "bg-success/10" : "bg-card")}>
          <span className="min-w-0 flex-1 space-y-1">
            <span className="block text-lg font-semibold">Workflow A</span>
            <span className="block text-sm text-muted-foreground">
              {on ? "On. New purchase requests follow the steps below." : "Off. Purchase requests follow the old steps."}
            </span>
          </span>
          {saving && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
          <Switch id="workflow-a" checked={on} disabled={saving} onCheckedChange={flip} />
        </label>
      )}

      {steps && on && !steps.has_fb_manager && (
        <p className="flex items-start gap-3 rounded-card bg-[#fdf1d6] p-4 text-sm font-medium text-[#a46800]">
          <AlertCircleIcon className="mt-0.5 size-5 shrink-0" />
          There is no F&B manager at this branch. Add one in Staff, or purchases will wait at the F&B step.
        </p>
      )}
      {steps && on && !steps.has_purchaser && (
        <p className="flex items-start gap-3 rounded-card bg-[#fdf1d6] p-4 text-sm font-medium text-[#a46800]">
          <AlertCircleIcon className="mt-0.5 size-5 shrink-0" />
          There is no purchaser at this branch. Add one in Staff, or you will have to tick the items yourself.
        </p>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-semibold">The steps of Workflow A</h2>
        <ol className="space-y-2">
          {STEPS.map((s, i) => (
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
          Only you and the purchaser see the money. Requests already sent keep the steps they started with.
        </p>
      </section>
    </div>
  );
}
