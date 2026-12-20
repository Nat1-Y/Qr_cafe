"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ClipboardCheckIcon } from "@/components/icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { Settings } from "@/lib/resources";
import { getUser } from "@/lib/auth";
import { isAllAccessRole } from "@/lib/permissions";
import { useIsClient } from "@/hooks/use-is-client";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Approver = "owner" | "store";

const OPTIONS: Array<{ id: Approver; title: string; description: string }> = [
  {
    id: "owner",
    title: "Owner",
    description: "The business Owner gives the final approval. The other store reviews first, then the items move after your OK.",
  },
  {
    id: "store",
    title: "Receiving Store",
    description: "The receiving store gives the final approval. After that store reviews and OKs the request, the items move without waiting for you.",
  },
];

export default function ItemRequestSettingsPage() {
  const isClient = useIsClient();
  const isOwner = isClient && isAllAccessRole(getUser()?.role);
  const [value, setValue] = useState<Approver | null>(null);
  const [saving, setSaving] = useState<Approver | null>(null);

  useEffect(() => {
    if (!isOwner) return;
    Settings.itemRequestFinalApprover()
      .then((d) => setValue(d.final_approver))
      .catch((e: unknown) => toast.error(friendlyError(e, "Couldn't load this setting.")));
  }, [isOwner]);

  const choose = async (next: Approver) => {
    if (next === value || saving) return;
    const prev = value;
    setValue(next);
    setSaving(next);
    try {
      const saved = await Settings.updateItemRequestFinalApprover(next);
      setValue(saved.final_approver);
      toast.success("Saved");
    } catch (e) {
      setValue(prev);
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setSaving(null);
    }
  };

  if (isClient && !isOwner) {
    return (
      <div className="space-y-6">
        <PageHeader title="Item requests" />
        <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">Only the owner can change this.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={<Link href="/dashboard/settings">Settings</Link>}
        title="Item requests"
        description="Who gives the final approval after the other store reviews an item request. This choice stays with this business."
      />

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ClipboardCheckIcon className="size-5 text-muted-foreground" />
            Final approver
          </CardTitle>
          <CardDescription>
            A storekeeper asks for items from another store. That store reviews the request first. Then the final approver you pick here finishes it.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {value == null ? (
            <>
              <Skeleton className="h-24 w-full rounded-card" />
              <Skeleton className="h-24 w-full rounded-card" />
            </>
          ) : (
            OPTIONS.map((option) => {
              const on = value === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={on}
                  disabled={saving !== null}
                  onClick={() => void choose(option.id)}
                  className={cn(
                    "w-full rounded-card border px-4 py-4 text-left transition-colors",
                    on ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/40",
                  )}>
                  <span className="flex items-center justify-between gap-3">
                    <span className="font-semibold text-foreground">{option.title}</span>
                    {on ? <span className="text-sm font-medium text-primary">Selected</span> : null}
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">{option.description}</span>
                </button>
              );
            })
          )}
          <Button variant="outline" asChild>
            <Link href="/dashboard/settings">Back to settings</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
