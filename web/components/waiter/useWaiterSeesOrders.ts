"use client";

import { useEffect, useState } from "react";
import { waiterServices as api } from "@/lib/waiter/api";

// Owner switch (Order rules → "Waiters see their orders and money"). Off means
// the waiter only sees the menu, sends orders and changes the PIN: no order
// history, no money. Remembered for this visit so pages don't blink.
let known: boolean | null = null;

/** `ready` is false until we know; show nothing about orders or money before. */
export function useWaiterSeesOrders(): { ready: boolean; seesOrders: boolean } {
  const [seesOrders, setSeesOrders] = useState<boolean | null>(known);

  useEffect(() => {
    let live = true;
    api.settings.getWaiterSeesOrdersSettings().then((r) => {
      known = r.waiter_sees_orders;
      if (live) setSeesOrders(known);
    });
    return () => {
      live = false;
    };
  }, []);

  return { ready: seesOrders !== null, seesOrders: seesOrders === true };
}
