"use client";

import { t } from "@/lib/i18n";
import { useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/api";
import { friendlyError } from "@/lib/errors";

type Branch = { id: string; name: string };
type Person = { role: string; is_active: boolean; branch_id: string | null };

const STEPS_OFF = ["Storekeeper asks", "Owner approves", "Purchaser buys", "Storekeeper receives"];
const STEPS_ON = ["Storekeeper asks", "Owner approves", "Purchaser buys", "F&B manager checks", "Owner's final OK"];

/**
 * Platform admin only: does this business want the F&B manager to measure
 * and check bought goods before the owner's final OK? Off by default; each
 * business chooses. Requests already sent keep the steps they started with.
 */
export function PurchaseStepsCard({
  businessId,
  on,
  branches,
  users,
  onChange,
}: {
  businessId: string;
  on: boolean;
  branches: Branch[];
  users: Person[];
  onChange: (on: boolean) => void;
}) {
  const [saving, setSaving] = useState(false);

  // Branches with nobody to do the check: their requests would wait for ever.
  const withoutFb = branches.filter(
    (b) => !users.some((u) => u.role === "fb_manager" && u.is_active && u.branch_id === b.id),
  );

  async function flip(next: boolean) {
    setSaving(true);
    try {
      await apiFetch(`/platform/businesses/${businessId}`, {
        method: "PATCH",
        body: JSON.stringify({ purchase_fb_check: next }),
      });
      onChange(next);
      toast.success(next ? "F&B check is on" : "F&B check is off");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  const steps = on ? STEPS_ON : STEPS_OFF;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Purchase steps</CardTitle>
        <CardDescription>Who checks what the purchaser bought before it goes into the store.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex cursor-pointer items-center gap-4 rounded-2xl bg-muted/50 px-4 py-3">
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-foreground">F&amp;B manager checks purchases</span>
            <span className="block text-sm text-muted-foreground">
              The F&amp;B manager measures what came, then the owner gives the final OK.
            </span>
          </span>
          <Switch checked={on} disabled={saving} onCheckedChange={flip} aria-label="F&B manager checks purchases" />
        </label>

        <ol className="flex flex-wrap items-center gap-2 text-sm">
          {steps.map((s, i) => (
            <li key={s} className="flex items-center gap-2">
              <span
                className={
                  i >= 3 && on
                    ? "rounded-full bg-[#efeafd] px-3 py-1 font-semibold text-[#6a4fc9]"
                    : "rounded-full bg-muted px-3 py-1 font-medium text-foreground"
                }>
                {`${i + 1}. ${t(s)}`}
              </span>
            </li>
          ))}
        </ol>

        {on && withoutFb.length > 0 && (
          <div className="rounded-2xl bg-[#fdf1d6] px-4 py-3 text-sm text-[#8a5a00]">
            <p className="font-semibold">{t("No F&B manager in: {names}", { names: withoutFb.map((b) => b.name).join(", ") })}</p>
            <p>Purchases there wait at the F&amp;B check. Add an F&amp;B manager to that branch in Staff.</p>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Requests already sent finish with the steps they started with.</p>
      </CardContent>
    </Card>
  );
}
