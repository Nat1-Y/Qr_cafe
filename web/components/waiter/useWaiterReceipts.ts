"use client";

import { useEffect, useState } from "react";
import { waiterServices as api } from "@/lib/waiter/api";

// Owner switch (Order rules → "Waiters send bank receipts"). On: waiters have
// My bank accounts, Verify receipts, Send receipts and "Left to send". Off (the
// default): none of that. Remembered for this visit so pages don't blink.
let known: boolean | null = null;

/** `ready` is false until we know; show nothing about receipts before. */
export function useWaiterReceipts(): { ready: boolean; receipts: boolean } {
  const [receipts, setReceipts] = useState<boolean | null>(known);

  useEffect(() => {
    let live = true;
    api.settings.getWaiterReceiptsSettings().then((r) => {
      known = r.waiter_receipts;
      if (live) setReceipts(known);
    });
    return () => {
      live = false;
    };
  }, []);

  return { ready: receipts !== null, receipts: receipts === true };
}
