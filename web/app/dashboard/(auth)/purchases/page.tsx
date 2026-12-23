"use client";

import { useState } from "react";

import { PageHeader } from "@/components/page-header";
import { CardGrid, PillTabs, usePlaceTones, useRequestList } from "@/components/requests/requests-list";

// The purchaser's page: what the owner approved, to buy. Tap "Bought" when done.
export default function PurchasesPage() {
  const [tab, setTab] = useState<"buy" | "bought">("buy");
  const toBuy = useRequestList("todo", "purchase");
  const all = useRequestList("all", "purchase");
  const placeTone = usePlaceTones();
  const bought = (all.rows ?? []).filter((r) => ["bought", "buy_check", "checking", "final_check", "received"].includes(r.status));
  const buyRows = toBuy.rows?.filter((r) => r.status === "approved") ?? null;

  const reload = async () => {
    await Promise.all([toBuy.reload(), all.reload()]);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="To buy" description="The owner approved these. Buy them, then tap Bought." />
      <PillTabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "buy", label: "To buy", count: buyRows?.length },
          { key: "bought", label: "Bought" },
        ]}
      />
      {tab === "buy" ? (
        <CardGrid rows={buyRows} reload={reload} placeTone={placeTone} empty="Nothing to buy now." />
      ) : (
        <CardGrid rows={all.rows === null ? null : bought} reload={reload} placeTone={placeTone} empty="Nothing bought yet." />
      )}
    </div>
  );
}
