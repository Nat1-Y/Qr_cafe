"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { CheckCircle2Icon, ClockIcon, ShoppingCartIcon, TruckIcon } from "@/components/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { StoreRequests, StockLocations, type StoreRequest } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import { StoreStat } from "@/components/store/store-cards";
import { placeTones } from "@/components/store/store-theme";
import { EmptyBox, RequestCard, useRequestActions } from "./request-card";

type Tab<K extends string> = { key: K; label: string; count?: number };

/** Round pill tabs. */
export function PillTabs<K extends string>({ tabs, value, onChange }: { tabs: Tab<K>[]; value: K; onChange: (k: K) => void }) {
  return (
    <div role="tablist" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.key)}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring",
              on ? "bg-primary text-white shadow-soft" : "bg-card text-muted-foreground shadow-soft hover:text-foreground",
            )}>
            {t.label}
            {t.count != null && t.count > 0 && (
              <span className={cn("rounded-full px-2 py-0.5 text-xs tabular-nums", on ? "bg-white/25" : "bg-[#fdf1d6] text-[#a46800]")}>
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Store colours that match the Store pages. */
export function usePlaceTones() {
  const [tonesMap, setTones] = useState<Record<string, Tone>>({});
  useEffect(() => {
    StockLocations.list()
      .then((p: { id: string }[]) => setTones(placeTones(p)))
      .catch(() => {});
  }, []);
  return tonesMap;
}

/** Load one list of requests, with actions that reload it. */
export function useRequestList(scope: "mine" | "todo" | "all", kind?: "item" | "purchase") {
  const [rows, setRows] = useState<StoreRequest[] | null>(null);
  const reload = useCallback(async () => {
    try {
      setRows(await StoreRequests.list(scope, kind));
    } catch (e) {
      toast.error(friendlyError(e));
      setRows([]);
    }
  }, [scope, kind]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load when the page opens
    reload();
  }, [reload]);
  return { rows, reload };
}

export function CardGrid({
  rows,
  empty,
  reload,
  placeTone,
  editHref,
}: {
  rows: StoreRequest[] | null;
  empty: string;
  reload: () => Promise<void> | void;
  placeTone?: Record<string, Tone>;
  editHref?: (r: StoreRequest) => string | undefined;
}) {
  const { actions, dialog } = useRequestActions(reload);
  if (rows === null)
    return (
      <div className="grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-56 rounded-card" />
        <Skeleton className="h-56 rounded-card" />
      </div>
    );
  return (
    <>
      {rows.length === 0 ? (
        <EmptyBox text={empty} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {rows.map((r) => (
            <RequestCard key={r.id} r={r} actions={actions} placeTone={placeTone} editHref={editHref?.(r)} />
          ))}
        </div>
      )}
      {dialog}
    </>
  );
}

// ── History & report ─────────────────────────────────────────────────────

type Period = "week" | "month" | "all";
type KindTab = "all" | "item" | "purchase";

const since = (p: Period) => {
  if (p === "all") return 0;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (p === "week") d.setDate(d.getDate() - 6);
  else d.setDate(1);
  return d.getTime();
};

export function RequestsHistory() {
  const { rows, reload } = useRequestList("all");
  const placeTone = usePlaceTones();
  const [period, setPeriod] = useState<Period>("month");
  const [kind, setKind] = useState<KindTab>("all");

  const inPeriod = useMemo(
    () => (rows ?? []).filter((r) => new Date(r.created_at).getTime() >= since(period)),
    [rows, period],
  );
  const shown = inPeriod.filter((r) => kind === "all" || r.kind === kind);
  const n = {
    item: inPeriod.filter((r) => r.kind === "item").length,
    purchase: inPeriod.filter((r) => r.kind === "purchase").length,
    finished: inPeriod.filter((r) => r.status === "done" || r.status === "received").length,
    open: inPeriod.filter((r) => !["done", "received", "cancelled"].includes(r.status)).length,
  };

  return (
    <div className="space-y-6">
      <PillTabs<Period>
        value={period}
        onChange={setPeriod}
        tabs={[
          { key: "week", label: "This week" },
          { key: "month", label: "This month" },
          { key: "all", label: "All time" },
        ]}
      />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StoreStat label="Item requests" value={rows ? n.item : "…"} icon={TruckIcon} tone={tones.sky} />
        <StoreStat label="Purchase requests" value={rows ? n.purchase : "…"} icon={ShoppingCartIcon} tone={tones.lilac} />
        <StoreStat label="Finished" value={rows ? n.finished : "…"} icon={CheckCircle2Icon} tone={tones.mint} />
        <StoreStat label="Still waiting" value={rows ? n.open : "…"} icon={ClockIcon} tone={tones.sun} />
      </div>
      <PillTabs<KindTab>
        value={kind}
        onChange={setKind}
        tabs={[
          { key: "all", label: "All" },
          { key: "item", label: "Item requests" },
          { key: "purchase", label: "Purchase requests" },
        ]}
      />
      <CardGrid rows={rows === null ? null : shown} reload={reload} placeTone={placeTone} empty="No requests in this time." />
    </div>
  );
}
