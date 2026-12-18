"use client";

import { useState } from "react";

import { PageHeader } from "@/components/page-header";
import { CardGrid, PillTabs, usePlaceTones, useRequestList } from "@/components/requests/requests-list";

// The F&B manager's page when "F&B manager checks purchases" is on for the
// business (platform admin → Businesses). The purchaser bought it: measure
// what came, change an amount if it is different, then tap Checked. The owner
// gives the final OK after that and the items go into the store.
export default function CheckPurchasesPage() {
  const [tab, setTab] = useState<"check" | "checked">("check");
  const todo = useRequestList("todo", "purchase");
  const all = useRequestList("all", "purchase");
  const placeTone = usePlaceTones();
  const toCheck = todo.rows?.filter((r) => r.can.approve) ?? null;
  const checked = all.rows === null ? null : all.rows.filter((r) => r.status === "final_check" || r.status === "received");

  const reload = async () => {
    await Promise.all([todo.reload(), all.reload()]);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Purchases to check" description="The purchaser bought these. Measure what came, then tap Checked." />
      <PillTabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "check", label: "To check", count: toCheck?.length },
          { key: "checked", label: "Checked" },
        ]}
      />
      {tab === "check" ? (
        <CardGrid rows={toCheck} reload={reload} placeTone={placeTone} empty="Nothing to check now." />
      ) : (
        <CardGrid rows={checked} reload={reload} placeTone={placeTone} empty="Nothing checked yet." />
      )}
    </div>
  );
}
