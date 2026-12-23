"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { WaiterEarningsByOrders } from "@/components/reports/waiter-earnings-orders";
import { WaiterEarningsByReceipts } from "@/components/reports/waiter-earnings-receipts";
import { Settings } from "@/lib/resources";

/**
 * The owner's Waiters page. Businesses whose waiters send bank receipts
 * (owner switch "Waiters send bank receipts", Settings › Order rules) see each
 * waiter's receipt money; everyone else sees earnings from orders.
 */
export default function WaiterEarningsPage() {
  const [receipts, setReceipts] = useState<boolean | null>(null);

  useEffect(() => {
    Settings.waiterReceipts()
      .then((d: { waiter_receipts?: boolean }) => setReceipts(d?.waiter_receipts === true))
      .catch(() => setReceipts(false));
  }, []);

  if (receipts === null) return <Skeleton className="h-96 w-full rounded-card" />;
  return receipts ? <WaiterEarningsByReceipts /> : <WaiterEarningsByOrders />;
}
