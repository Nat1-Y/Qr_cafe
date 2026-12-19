"use client";

import { useRouter } from "next/navigation";
import { ArrowLeftIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import BranchBadge from "@/components/waiter/BranchBadge";
import { CheckReceiptsBoard, type CheckResult } from "@/components/receipts/check-receipts";
import { waiterServices } from "@/lib/waiter/api";

export default function WaiterCheckReceiptsPage() {
  const router = useRouter();

  return (
    <CheckReceiptsBoard
      simple
      className="max-w-3xl p-4 md:p-8"
      title="Send receipts"
      description="Drop transfer screenshots to send them to the owner. Each one is checked with its bank: real, paid to the café, and from the last 24 hours."
      headerAction={
        <>
          <BranchBadge />
          <Button variant="outline" className="h-12" onClick={() => router.push("/waiter")}>
            <ArrowLeftIcon />
            Home
          </Button>
        </>
      }
      check={async (body) => {
        const res = await waiterServices.receipts.check(body);
        return (res.data?.data ?? res.data) as CheckResult;
      }}
    />
  );
}
