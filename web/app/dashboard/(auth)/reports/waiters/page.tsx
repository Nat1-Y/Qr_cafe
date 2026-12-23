"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { WaiterEarnings } from "@/components/reports/waiter-earnings";
import { Settings } from "@/lib/resources";

/**
 * The owner's Waiter earnings page: each waiter's money and every order they
 * took. When the owner turned on "Waiters send bank receipts" (Settings ›
 * Order rules), each waiter also shows their receipt money.
 */
export default function WaiterEarningsPage() {
  const [receipts, setReceipts] = useState<boolean | null>(null);

  useEffect(() => {
    Settings.waiterReceipts()
      .then((d: { waiter_receipts?: boolean }) => setReceipts(d?.waiter_receipts === true))
      .catch(() => setReceipts(false));
  }, []);

  if (receipts === null) return <Skeleton className="h-96 w-full rounded-card" />;
  return <WaiterEarnings receipts={receipts} />;
}
