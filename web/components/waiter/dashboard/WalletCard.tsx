"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRightIcon, WalletCardsIcon } from "@/components/icons";
import { waiterServices as api } from "@/lib/waiter/api";
import { formatETB } from "@/lib/format";

type Mine = { balance: number };

/** Waiter home: one line with the money in my wallet. Opens My wallet. */
export function WalletCard() {
  const [data, setData] = useState<Mine | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      api.wallet
        .mine()
        .then((r) => live && setData(r.data?.data ?? null))
        .catch(() => {});
    load();
    // Quietly fresh: a paid order adds money while the waiter works.
    const t = setInterval(load, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  return (
    <Link
      href="/waiter/wallet"
      className="flex h-14 items-center gap-3 rounded-full bg-card pr-4 pl-2 shadow-soft transition-colors outline-none hover:bg-row-hover focus-visible:ring-4 focus-visible:ring-ring">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#0b7d86] text-white">
        <WalletCardsIcon className="size-5" />
      </span>
      <span className="min-w-0 flex-1 truncate text-base font-medium text-muted-foreground">My wallet</span>
      <span className="text-lg font-semibold text-foreground tabular-nums">{data ? formatETB(data.balance) : "…"}</span>
      <ChevronRightIcon className="size-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}
