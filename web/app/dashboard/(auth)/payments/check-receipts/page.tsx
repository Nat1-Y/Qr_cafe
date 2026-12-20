"use client";

import { useState } from "react";
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { CheckReceiptsBoard, type CheckResult } from "@/components/receipts/check-receipts";
import { WaiterReceiptsPanel } from "@/components/receipts/waiter-receipts-panel";
import { WaiterIncomeHistory } from "@/components/receipts/waiter-income-history";
import { apiFetch } from "@/lib/api";
import { getUser } from "@/lib/auth";
import { isAllAccessRole } from "@/lib/permissions";
import { useIsClient } from "@/hooks/use-is-client";

// Daily work › Check receipts (owner only). One tab checks a pile of
// screenshots. The Waiters tab is the night check: cash sales, receipts the
// waiter sent, and what is still left.

type Tab = "check" | "waiters" | "history";

export default function CheckReceiptsPage() {
  const isClient = useIsClient();
  const isOwner = isClient && isAllAccessRole(getUser()?.role);
  const [tab, setTab] = useState<Tab>("check");

  if (isClient && !isOwner) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 pt-2">
        <PageHeader title="Check receipts" />
        <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">Only the owner can check receipts.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <Segmented<Tab>
        aria-label="Receipt pages"
        value={tab}
        onChange={setTab}
        options={[
          { value: "check", label: "Check receipts" },
          { value: "waiters", label: "Waiters" },
          { value: "history", label: "Income history" },
        ]}
      />

      {tab === "check" ? (
        <CheckReceiptsBoard
          className="pt-0"
          description="Drop many transfer screenshots at once. Each one is checked with its bank: real, paid to your account, and from the last 24 hours."
          check={async (body) => {
            const res = await apiFetch<{ data: CheckResult }>("/receipt-checks", {
              method: "POST",
              body: JSON.stringify(body),
            });
            return res.data;
          }}
        />
      ) : tab === "waiters" ? (
        <>
          <PageHeader
            title="Waiters"
            description="Money to get, receipts the waiter sent you, which café account the money went to, and what is still left. Before yesterday, yesterday, today, and the total."
          />
          <WaiterReceiptsPanel />
        </>
      ) : (
        <>
          <PageHeader
            title="Income history"
            description="Each day stays on its own. Filter one day, a range, or all time."
          />
          <WaiterIncomeHistory />
        </>
      )}
    </div>
  );
}
