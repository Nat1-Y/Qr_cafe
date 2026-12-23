"use client";

import { useEffect, useState } from "react";
import { toast } from "@/lib/i18n/toast";
import { BanknoteIcon, RefreshCw, SendIcon, WalletIcon } from "@/components/icons";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { DateFilterBar, todayIso, type DateRange } from "@/components/date-filter-bar";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { apiFetch } from "@/lib/api";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type AccountTotal = { method: string; account: string; name: string; label: string; amount: number };
type WaiterMoney = { id: string; name: string; cash: number; sent: number; left: number };
type WaiterTotals = WaiterMoney & { accounts: AccountTotal[] };
type WaiterDetail = WaiterTotals;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

/**
 * Waiters and their bank receipts: money to get, receipts sent, amount left,
 * by café account. Shown when the owner turned on "Waiters send bank
 * receipts" (Settings › Order rules); see app/dashboard/(auth)/reports/waiters.
 */
export function WaiterEarningsByReceipts() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dateRange, setDateRange] = useState<DateRange>(() => ({ from: todayIso(), to: todayIso() }));
  const [viewingLabel, setViewingLabel] = useState("Today");
  const [waiters, setWaiters] = useState<WaiterMoney[]>([]);
  const [all, setAll] = useState<WaiterTotals | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<WaiterDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const from = dateRange.from || todayIso();
  const to = dateRange.to || from;

  const fetchList = async () => {
    const res = await apiFetch<{ data: { waiters: WaiterMoney[]; all: WaiterTotals } }>(
      `/receipt-checks/waiters?from=${from}&to=${to}`,
    );
    setWaiters(res.data?.waiters ?? []);
    setAll(res.data?.all ?? null);
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        await fetchList();
      } catch (e) {
        if (alive) toast.error(friendlyError(e, "Couldn't load waiter money. Please try again."));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  useEffect(() => {
    if (!openId) {
      setDetail(null);
      return;
    }
    let live = true;
    setDetailLoading(true);
    apiFetch<{ data: { waiter: { id: string; name: string }; cash: number; sent: number; left: number; accounts: AccountTotal[] } }>(
      `/receipt-checks/waiters/${openId}?from=${from}&to=${to}`,
    )
      .then((r) => {
        if (!live) return;
        setDetail({
          id: r.data.waiter.id,
          name: r.data.waiter.name,
          cash: r.data.cash ?? 0,
          sent: r.data.sent ?? 0,
          left: r.data.left ?? 0,
          accounts: r.data.accounts ?? [],
        });
      })
      .catch((e) => live && toast.error(friendlyError(e, "Couldn't load this waiter's money.")))
      .finally(() => live && setDetailLoading(false));
    return () => {
      live = false;
    };
  }, [openId, from, to]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchList();
      if (openId) {
        const r = await apiFetch<{
          data: { waiter: { id: string; name: string }; cash: number; sent: number; left: number; accounts: AccountTotal[] };
        }>(`/receipt-checks/waiters/${openId}?from=${from}&to=${to}`);
        setDetail({
          id: r.data.waiter.id,
          name: r.data.waiter.name,
          cash: r.data.cash ?? 0,
          sent: r.data.sent ?? 0,
          left: r.data.left ?? 0,
          accounts: r.data.accounts ?? [],
        });
      }
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't refresh. Please try again."));
    } finally {
      setRefreshing(false);
    }
  };

  const totals = all ?? { id: "all", name: "All waiters", cash: 0, sent: 0, left: 0, accounts: [] };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Waiter earnings"
        description="Money you should get from each waiter, and how much verified they sent you."
        action={
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing || loading}>
            <RefreshCw className={`mr-2 size-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      <Card>
        <CardContent className="pt-6">
          <DateFilterBar
            onChange={(range, meta) => {
              setDateRange(range);
              setViewingLabel(meta.label);
            }}
          />
        </CardContent>
      </Card>

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-24 w-full rounded-card" />
            ))}
          </div>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-card" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StoreStat label="Money to get" value={formatETB(totals.cash)} icon={BanknoteIcon} tone={tones.mint} />
            <StoreStat label="Verified sent" value={formatETB(totals.sent)} icon={SendIcon} tone={tones.sea} />
            <StoreStat label="Left to send" value={formatETB(totals.left)} icon={WalletIcon} tone={tones.sun} />
          </div>
          {totals.accounts.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {totals.accounts.map((a) => (
                <StoreStat
                  key={`${a.method}:${a.account || a.label}`}
                  label={a.label}
                  value={formatETB(a.amount)}
                  icon={WalletIcon}
                  tone={tones.sea}
                />
              ))}
            </div>
          ) : null}

          <div className="space-y-3">
            <h2 className="text-lg font-medium">Each waiter · {viewingLabel}</h2>
            {waiters.length === 0 ? (
              <Card>
                <CardContent className="text-muted-foreground py-12 text-center text-sm">No waiters yet.</CardContent>
              </Card>
            ) : (
              <>
                {waiters.map((w) => (
                  <WaiterMoneyRow key={w.id} waiter={w} selected={openId === w.id} onClick={() => setOpenId(w.id)} />
                ))}
                {all ? (
                  <WaiterMoneyRow waiter={all} selected={openId === "all"} onClick={() => setOpenId("all")} />
                ) : null}
              </>
            )}
          </div>

          {openId ? (
            <section className="space-y-4 rounded-card bg-card p-5 shadow-soft sm:p-6">
              {detailLoading || !detail ? (
                <p className="text-muted-foreground py-8 text-center text-sm">Loading money…</p>
              ) : (
                <>
                  <div className="flex items-center gap-3">
                    <div className="bg-primary/10 text-primary flex size-12 shrink-0 items-center justify-center rounded-full font-semibold">
                      {initials(detail.name)}
                    </div>
                    <div className="min-w-0">
                      <h2 className="truncate text-xl font-semibold">{detail.name}</h2>
                      <p className="text-muted-foreground text-sm">{viewingLabel}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <StoreStat label="Money to get" value={formatETB(detail.cash)} icon={BanknoteIcon} tone={tones.mint} />
                    <StoreStat label="Verified sent" value={formatETB(detail.sent)} icon={SendIcon} tone={tones.sea} />
                    <StoreStat label="Left to send" value={formatETB(detail.left)} icon={WalletIcon} tone={tones.sun} />
                  </div>
                  {detail.accounts.length > 0 ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {detail.accounts.map((a) => (
                        <StoreStat
                          key={`${a.method}:${a.account || a.label}`}
                          label={a.label}
                          value={formatETB(a.amount)}
                          icon={WalletIcon}
                          tone={tones.sea}
                        />
                      ))}
                    </div>
                  ) : null}
                </>
              )}
            </section>
          ) : (
            <p className="text-muted-foreground rounded-card bg-card p-8 text-center text-sm shadow-soft">
              Choose a waiter to see the money to get and what they verified and sent.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function WaiterMoneyRow({
  waiter,
  selected,
  onClick,
}: {
  waiter: WaiterMoney;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "shadow-soft hover:shadow-glow focus-visible:ring-ring block w-full rounded-card p-4 text-left transition-shadow focus-visible:ring-2 focus-visible:outline-none sm:p-5",
        selected ? "bg-primary/5 ring-2 ring-primary/30" : "bg-card",
      )}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-3 sm:w-48 sm:shrink-0">
          <div className="bg-primary/10 text-primary flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold">
            {initials(waiter.name)}
          </div>
          <p className="truncate font-semibold">{waiter.name}</p>
        </div>
        <div className="grid flex-1 grid-cols-3 gap-3">
          <div>
            <p className="text-muted-foreground text-[11px] font-semibold">Money to get</p>
            <p className="text-success truncate text-sm font-semibold sm:text-base">{formatETB(waiter.cash)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-[11px] font-semibold">Verified sent</p>
            <p className="truncate text-sm font-semibold sm:text-base">{formatETB(waiter.sent)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-[11px] font-semibold">Left to send</p>
            <p className={cn("truncate text-sm font-semibold sm:text-base", waiter.left > 0 ? "text-warning" : "text-muted-foreground")}>
              {formatETB(waiter.left)}
            </p>
          </div>
        </div>
      </div>
    </button>
  );
}
