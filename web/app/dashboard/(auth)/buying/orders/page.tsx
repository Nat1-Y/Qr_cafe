"use client";
/* eslint-disable react-hooks/set-state-in-effect -- forms reset when a dialog opens; lists reload when a filter changes */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import { PlusIcon, ShoppingCartIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { tones } from "@/components/layout/sidebar/nav-data";
import { ORDER_STATUS, toneOf } from "@/components/buying/buying-theme";
import { BackToBuying, EmptyCard, Letter, LoadingCards, StatusPill, dayText, useBuyingMe } from "@/components/buying/buying-ui";
import type { OrderRow } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";

type Show = "open" | "coming" | "done" | "all";
const STATUS_FOR: Record<Show, string | undefined> = {
  open: "draft,waiting,sent_back,approved",
  coming: "ordered,partly_received",
  done: "received,closed,cancelled,rejected",
  all: undefined,
};

export default function OrdersPage() {
  const { me } = useBuyingMe();
  const [show, setShow] = useState<Show>("open");
  const [rows, setRows] = useState<OrderRow[] | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let live = true;
    setRows(null);
    Buying.orders({ status: STATUS_FOR[show] })
      .then((r: OrderRow[]) => live && setRows(r))
      .catch((e) => live && toast.error(friendlyError(e, "Couldn't load buy orders.")));
    return () => {
      live = false;
    };
  }, [show]);

  const list = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (rows ?? []).filter((o) => !t || `${o.code} ${o.supplier_name ?? ""} ${(o.item_names ?? []).join(" ")}`.toLowerCase().includes(t));
  }, [rows, search]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <BackToBuying />
      <PageHeader
        title="Buy orders"
        description="What we ask suppliers for."
        action={
          <>
            <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search supplier or item" wrapperClassName="sm:w-60" />
            {me?.abilities.buy && (
              <Button asChild>
                <Link href="/dashboard/buying/orders/new">
                  <PlusIcon /> New buy order
                </Link>
              </Button>
            )}
          </>
        }
      />
      <Segmented<Show>
        aria-label="Which orders"
        value={show}
        onChange={setShow}
        options={[
          { value: "open", label: "Not ordered yet" },
          { value: "coming", label: "Coming" },
          { value: "done", label: "Done" },
          { value: "all", label: "All" },
        ]}
      />
      <div className="space-y-3">
        {rows === null ? (
          <LoadingCards />
        ) : list.length === 0 ? (
          <EmptyCard icon={ShoppingCartIcon} tone={tones.berry} title={search ? "Nothing matches." : "No buy orders here."} />
        ) : (
          list.map((o) => (
            <Link
              key={o.id}
              href={`/dashboard/buying/orders/${o.id}`}
              className="flex flex-col gap-3 rounded-card bg-card p-5 shadow-soft outline-none transition-[transform,box-shadow] hover:shadow-pop focus-visible:ring-4 focus-visible:ring-ring motion-safe:hover:-translate-y-px sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <Letter text={o.supplier_name ?? "?"} tone={toneOf(o.supplier_id)} />
                <div className="min-w-0">
                  <p className="truncate font-semibold">
                    {o.supplier_name} <span className="font-normal text-muted-foreground">· {o.code}</span>
                  </p>
                  <p className="truncate text-sm text-muted-foreground">{(o.item_names ?? []).join(", ")}{(o.item_count ?? 0) > 4 ? "…" : ""}</p>
                  <p className="text-xs text-muted-foreground">
                    {dayText(o.created_at)}
                    {o.expected_date ? ` · comes ${dayText(o.expected_date)}` : ""}
                    {o.created_by_name ? ` · by ${o.created_by_name}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end">
                <StatusPill look={ORDER_STATUS[o.status]} />
                <p className="text-xl font-semibold tabular-nums">{formatETB(o.total)}</p>
              </div>
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
