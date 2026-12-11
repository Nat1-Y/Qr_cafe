"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRightIcon, WalletCardsIcon } from "@/components/icons";
import { waiterServices as api } from "@/lib/waiter/api";
import { formatETB } from "@/lib/format";

type Mine = { balance: number; earned_today: number };

/** Waiter home: what is in my wallet, and what I earned today. Opens My wallet. */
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
      className="flex items-center gap-4 rounded-card bg-[#0b7d86] p-5 text-white shadow-soft transition-[transform,box-shadow] duration-200 outline-none hover:shadow-pop focus-visible:ring-4 focus-visible:ring-ring motion-safe:hover:-translate-y-px">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/15">
        <WalletCardsIcon className="size-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-white/80">My wallet</p>
        <p className="text-2xl leading-tight font-semibold tabular-nums">{data ? formatETB(data.balance) : "…"}</p>
        {data && data.earned_today > 0 && (
          <p className="text-sm text-white/85">+{formatETB(data.earned_today)} today</p>
        )}
      </div>
      <ChevronRightIcon className="size-5 shrink-0 text-white/80" />
    </Link>
  );
}
