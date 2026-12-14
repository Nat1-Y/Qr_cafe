"use client";

import { t } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { BanknoteIcon, Coins, TrendingUp, WalletIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { Avatar, daysAgo } from "@/components/debts/debts-ui";
import { PayDialog, RewardsEditor, WaiterSheet, type PayWho } from "@/components/waiter-wallet/wallet-ui";
import { WaiterWallet, type WalletOverview, type WalletWaiter } from "@/lib/waiter-wallet";
import { getUser } from "@/lib/auth";
import { isAllAccessRole } from "@/lib/permissions";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { useIsClient } from "@/hooks/use-is-client";

// Waiter wallet: money waiters get for each item they sell. The owner sets
// the money per item, sees each wallet, and pays the waiters.

type Tab = "wallets" | "items";

export default function WaiterWalletPage() {
  const isClient = useIsClient();
  const isOwner = isClient && isAllAccessRole(getUser()?.role);

  const [tab, setTab] = useState<Tab>("wallets");
  const [data, setData] = useState<WalletOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);
  const [paying, setPaying] = useState<PayWho | null>(null);

  useEffect(() => {
    if (!isOwner) return;
    let live = true;
    WaiterWallet.overview()
      .then((d) => {
        if (!live) return;
        setData(d);
        setFailed(false);
      })
      .catch((e) => {
        if (!live) return;
        toast.error(friendlyError(e, "Couldn't load the wallets. Please try again."));
        setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [isOwner, reload]);

  const refresh = () => setReload((n) => n + 1);

  if (isClient && !isOwner) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 pt-2">
        <PageHeader title="Waiter wallet" />
        <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">
          Only the owner can see waiter wallets.
        </p>
      </div>
    );
  }

  const totals = data?.totals;

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <PageHeader title="Waiter wallet" description="Money your waiters get for each item they sell." />

      <Segmented<Tab>
        aria-label="Wallet pages"
        value={tab}
        onChange={setTab}
        options={[
          { value: "wallets", label: "Wallets" },
          { value: "items", label: "Money per item" },
        ]}
      />

      {tab === "items" ? (
        <RewardsEditor onSaved={refresh} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
            <StoreStat label="To pay waiters" value={totals ? formatETB(totals.balance) : "…"} icon={WalletIcon} tone={tones.sea} />
            <StoreStat label="Earned today" value={totals ? formatETB(totals.earned_today) : "…"} icon={TrendingUp} tone={tones.mint} />
            <StoreStat
              label="Paid this month"
              value={totals ? formatETB(totals.paid_this_month) : "…"}
              icon={BanknoteIcon}
              tone={tones.lilac}
            />
          </div>

          {data && !data.has_rewards && (
            <div className={cn("flex flex-col gap-3 rounded-card p-5 sm:flex-row sm:items-center sm:justify-between", tones.sun.tile)}>
              <div className="flex items-start gap-3">
                <span className={cn("grid size-10 shrink-0 place-items-center rounded-2xl text-white", tones.sun.bold)}>
                  <Coins className="size-5" />
                </span>
                <div>
                  <p className="font-semibold">Set money per item first</p>
                  <p className="text-sm text-muted-foreground">Example: 1 beer = 2 birr for the waiter. Wallets start filling from that day.</p>
                </div>
              </div>
              <Button onClick={() => setTab("items")}>Set money per item</Button>
            </div>
          )}

          <div className="space-y-3">
            {failed && !data ? (
              <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-12 text-center shadow-soft">
                <p className="font-semibold">Couldn&apos;t load the wallets.</p>
                <Button variant="outline" onClick={refresh}>
                  Try again
                </Button>
              </div>
            ) : !data ? (
              [...Array(3)].map((_, i) => <Skeleton key={i} className="h-24 rounded-card" />)
            ) : data.waiters.length === 0 ? (
              <p className="rounded-card bg-card px-6 py-14 text-center text-muted-foreground shadow-soft">
                No waiters yet. Add waiters on the Staff page.
              </p>
            ) : (
              data.waiters.map((w) => (
                <WaiterCard
                  key={w.id}
                  waiter={w}
                  onOpen={() => setOpen({ id: w.id, name: w.name })}
                  onPay={() => setPaying({ id: w.id, name: w.name, balance: w.balance })}
                />
              ))
            )}
          </div>
        </>
      )}

      <WaiterSheet
        waiter={paying ? null : open}
        today={data?.today ?? ""}
        reloadKey={reload}
        onClose={() => setOpen(null)}
        onPay={(w) => setPaying(w)}
        onChanged={refresh}
      />

      <PayDialog
        key={paying?.id ?? "closed"}
        who={paying}
        onClose={() => setPaying(null)}
        onSaved={() => {
          setPaying(null);
          refresh();
        }}
      />
    </div>
  );
}

function WaiterCard({ waiter: w, onOpen, onPay }: { waiter: WalletWaiter; onOpen: () => void; onPay: () => void }) {
  const lastPaid = daysAgo(w.last_paid_at);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onOpen();
        }
      }}
      className="flex cursor-pointer items-center gap-4 rounded-card bg-card p-4 shadow-soft transition-[transform,box-shadow] duration-200 outline-none hover:shadow-pop focus-visible:ring-4 focus-visible:ring-ring motion-safe:hover:-translate-y-px sm:p-5">
      <Avatar id={w.id} name={w.name} className="hidden sm:grid" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="truncate text-base font-semibold">{w.name}</p>
        <p className="truncate text-sm text-muted-foreground">
          {w.earned_today > 0 ? (
            <span className={cn("font-medium", tones.mint.ink)}>{t("+{amount} today", { amount: formatETB(w.earned_today) })}</span>
          ) : (
            "Nothing today yet"
          )}
          {" · "}
          {lastPaid ? `last paid ${lastPaid}` : "not paid yet"}
        </p>
      </div>
      <div className="text-right">
        <p className="text-xs font-medium text-muted-foreground">Wallet</p>
        <p className="text-xl leading-tight font-semibold tabular-nums sm:text-2xl">{formatETB(w.balance)}</p>
      </div>
      <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <Button onClick={onPay} disabled={w.balance <= 0}>
          Pay
        </Button>
      </div>
    </div>
  );
}
