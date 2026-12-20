"use client";

import { useRouter } from "next/navigation";
import { ArrowLeftIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import BranchBadge from "@/components/waiter/BranchBadge";
import { CheckReceiptsBoard, type CheckResult } from "@/components/receipts/check-receipts";
import { waiterServices } from "@/lib/waiter/api";

export default function WaiterVerifyReceiptsPage() {
  const router = useRouter();

  return (
    <CheckReceiptsBoard
      simple
      className="max-w-3xl p-4 md:p-8"
      title="Verify receipts"
      description="Drop transfer screenshots to check them. Each one is checked with its bank: real, paid to your account or the café, and from the last 24 hours. This only checks. It does not send the receipt."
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
        const res = await waiterServices.receipts.verify(body);
        return (res.data?.data ?? res.data) as CheckResult;
      }}
    />
  );
}
