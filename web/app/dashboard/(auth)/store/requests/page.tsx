"use client";

import { useState } from "react";

import { PageHeader } from "@/components/page-header";
import { CardGrid, PillTabs, usePlaceTones, useRequestList } from "@/components/requests/requests-list";
import { RequestsHistory } from "@/components/requests/requests-history";

// The owner's requests: approve or send back what the storekeepers ask for.
export default function OwnerRequestsPage() {
  const [tab, setTab] = useState<"wait" | "all">("wait");
  const todo = useRequestList("todo");
  const placeTone = usePlaceTones();
  const waiting = todo.rows?.filter((r) => r.can.approve) ?? null;

  return (
    <div className="space-y-6">
      <PageHeader title="Requests" description="What the storekeepers ask for." />
      <PillTabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "wait", label: "Waiting for you", count: waiting?.length },
          { key: "all", label: "History & report" },
        ]}
      />
      {tab === "wait" ? (
        <CardGrid rows={waiting} reload={todo.reload} placeTone={placeTone} empty="Nothing waiting for you." />
      ) : (
        <RequestsHistory />
      )}
    </div>
  );
}
