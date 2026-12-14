"use client";
import { tn } from "@/lib/i18n";
/* eslint-disable react-hooks/set-state-in-effect -- forms reset when a dialog opens; lists reload when a filter changes */

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import { CheckIcon, ClipboardListIcon, PlusIcon, ShoppingCartIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { tones } from "@/components/layout/sidebar/nav-data";
import { REQUEST_STATUS } from "@/components/buying/buying-theme";
import { BackToBuying, EmptyCard, Letter, LoadingCards, StatusPill, dayText, plural, qtyText, useBuyingMe } from "@/components/buying/buying-ui";
import type { RequestRow } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Show = "waiting" | "approved" | "mine" | "all";

export default function RequestsPage() {
  return (
    <Suspense fallback={<LoadingCards />}>
      <Requests />
    </Suspense>
  );
}

function Requests() {
  const params = useSearchParams();
  const { me } = useBuyingMe();
  const seeAll = me?.abilities.seeAll ?? false;
  const [show, setShow] = useState<Show>(params.get("scope") === "mine" ? "mine" : "waiting");
  const [rows, setRows] = useState<RequestRow[] | null>(null);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!me) return;
    if (!seeAll && show !== "mine") setShow("mine");
  }, [me, seeAll, show]);

  useEffect(() => {
    if (!me) return;
    let live = true;
    setRows(null);
    const q =
      show === "mine"
        ? { scope: "mine" as const }
        : show === "waiting"
          ? { scope: "all" as const, status: "waiting,sent_back" }
          : show === "approved"
            ? { scope: "all" as const, status: "approved" }
            : { scope: "all" as const };
    Buying.requests(q)
      .then((r: RequestRow[]) => live && setRows(r))
      .catch((e) => live && toast.error(friendlyError(e)));
    return () => {
      live = false;
    };
  }, [me, show]);

  const list = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (rows ?? []).filter((r) => !t || `${r.code} ${r.requested_by_name ?? ""} ${r.items.map((i) => i.name).join(" ")}`.toLowerCase().includes(t));
  }, [rows, search]);

  const canOrder = me?.abilities.buy && show === "approved";
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <BackToBuying />
      <PageHeader
        title="Requests"
        description="What staff asked for."
        action={
          <>
            <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search item or person" wrapperClassName="sm:w-60" />
            <Button asChild>
              <Link href="/dashboard/buying/requests/new">
                <PlusIcon /> Ask for items
              </Link>
            </Button>
          </>
        }
      />
      {seeAll && (
        <Segmented<Show>
          aria-label="Which requests"
          value={show}
          onChange={(v) => {
            setShow(v);
            setPicked(new Set());
          }}
          options={[
            { value: "waiting", label: "Waiting" },
            { value: "approved", label: "Approved, to order" },
            { value: "mine", label: "Mine" },
            { value: "all", label: "All" },
          ]}
        />
      )}

      {canOrder && picked.size > 0 && (
        <div className={cn("glass sticky top-20 z-20 flex flex-wrap items-center gap-3 rounded-card p-4 shadow-pop")}>
          <p className="flex-1 font-semibold">{tn(picked.size, "{n} request chosen", "{n} requests chosen")}</p>
          <Button asChild className={cn("text-white", tones.berry.bold)}>
            <Link href={`/dashboard/buying/orders/new?requests=${[...picked].join(",")}`}>
              <ShoppingCartIcon /> Make one buy order
            </Link>
          </Button>
        </div>
      )}

      <div className="space-y-3">
        {rows === null ? (
          <LoadingCards />
        ) : list.length === 0 ? (
          <EmptyCard
            icon={ClipboardListIcon}
            tone={tones.sky}
            title={search ? "Nothing matches." : show === "waiting" ? "No requests waiting." : show === "approved" ? "Nothing to order now." : "No requests yet."}
            text={show === "approved" ? "Approved requests show here, ready to become a buy order." : undefined}
          />
        ) : (
          list.map((r) => {
            const on = picked.has(r.id);
            return (
              <div key={r.id} className={cn("flex items-stretch gap-2 rounded-card bg-card shadow-soft transition-shadow", on && "ring-2 ring-[#9a3aa6]")}>
                {canOrder && (
                  <button
                    type="button"
                    aria-label={on ? `Take ${r.code} off` : `Choose ${r.code}`}
                    aria-pressed={on}
                    onClick={() => toggle(r.id)}
                    className="grid w-14 shrink-0 place-items-center rounded-l-card hover:bg-muted/50">
                    <span className={cn("grid size-7 place-items-center rounded-lg", on ? cn(tones.berry.bold, "text-white") : "bg-muted")}>
                      {on && <CheckIcon className="size-4" />}
                    </span>
                  </button>
                )}
                <Link href={`/dashboard/buying/requests/${r.id}`} className={cn("flex min-w-0 flex-1 flex-col gap-3 p-5 outline-none focus-visible:ring-4 focus-visible:ring-ring", canOrder && "pl-0")}>
                  <div className="flex items-start gap-3">
                    <Letter text={r.requested_by_name ?? r.code} tone={tones.sky} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">
                        {r.requested_by_name ?? "Staff"} <span className="font-normal text-muted-foreground">· {r.code}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {dayText(r.sent_at ?? r.created_at)}
                        {r.needed_by ? ` · needed by ${dayText(r.needed_by)}` : ""}
                        {r.rounds > 1 ? ` · sent ${r.rounds} times` : ""}
                      </p>
                    </div>
                    <StatusPill look={REQUEST_STATUS[r.status]} />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {r.items.slice(0, 6).map((i) => (
                      <span key={i.id} className="rounded-full bg-muted/70 px-3 py-1 text-sm">
                        {i.name} <b className="tabular-nums">{qtyText(i.quantity)}</b> {i.unit}
                      </span>
                    ))}
                    {r.items.length > 6 && <span className="px-2 py-1 text-sm text-muted-foreground">+{r.items.length - 6} more</span>}
                  </div>
                </Link>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
