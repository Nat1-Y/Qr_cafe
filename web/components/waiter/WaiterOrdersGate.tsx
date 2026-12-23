"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import LoadingSpinner from "@/components/waiter/LoadingSpinner";
import { useWaiterSeesOrders } from "@/components/waiter/useWaiterSeesOrders";

/** Pages with the waiter's orders or money. If the owner turned that off, go
 *  home at once; nothing is drawn before we know. */
export function WaiterOrdersGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { ready, seesOrders } = useWaiterSeesOrders();

  useEffect(() => {
    if (ready && !seesOrders) router.replace("/waiter");
  }, [ready, seesOrders, router]);

  if (!ready || !seesOrders) return <LoadingSpinner text="Loading…" />;
  return <>{children}</>;
}
