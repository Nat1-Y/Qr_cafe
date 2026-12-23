"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import LoadingSpinner from "@/components/waiter/LoadingSpinner";
import { useWaiterReceipts } from "@/components/waiter/useWaiterReceipts";

/** The waiter's receipt pages. If the owner hasn't turned receipts on, go
 *  home at once; nothing is drawn before we know. */
export function WaiterReceiptsGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { ready, receipts } = useWaiterReceipts();

  useEffect(() => {
    if (ready && !receipts) router.replace("/waiter");
  }, [ready, receipts, router]);

  if (!ready || !receipts) return <LoadingSpinner text="Loading…" />;
  return <>{children}</>;
}
