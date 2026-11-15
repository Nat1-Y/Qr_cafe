"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon, RefreshCwIcon, SmartphoneIcon } from "@/components/icons";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { DateFilterBar, type DateRange } from "@/components/date-filter-bar";
import { StatusBadge } from "@/components/status-badge";
import { Payments } from "@/lib/resources";
import { formatETB, shortDate } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type MethodTotal = {
  method: string;
  name: string;
  enabled: boolean;
  amount: number;
  count: number;
  refunded: number;
  share: number;
};

type CustomerPayment = {
  id: string;
  order_id: string | null;
  order_number: number | null;
  table_number: number | null;
  amount: number | null;
  payment_method: string | null;
  method_name: string | null;
  status: string | null;
  paid_at: string | null;
  created_at: string;
};

type Summary = {
  total: number;
  paid_count: number;
  average: number;
  by_method: MethodTotal[];
  payments: CustomerPayment[];
  count: number;
  page: number;
  limit: number;
};

const PAGE_SIZE = 20;
const EMPTY: Summary = {
  total: 0,
  paid_count: 0,
  average: 0,
  by_method: [],
  payments: [],
  count: 0,
  page: 1,
  limit: PAGE_SIZE,
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function CustomerPaymentsPage() {
  const [range, setRange] = useState<DateRange | null>(null);
  const [rangeLabel, setRangeLabel] = useState("Today");
  const [method, setMethod] = useState<string>("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Summary>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (spinner = false) => {
      if (!range) return;
      if (spinner) setRefreshing(true);
      try {
        const params: Record<string, string | number> = { page, limit: PAGE_SIZE };
        if (range.from) params.date_from = range.from;
        if (range.to) params.date_to = range.to;
        if (method) params.payment_method = method;
        const res = await Payments.customer(params);
        setData({ ...EMPTY, ...(res ?? {}) });
      } catch (e) {
        toast.error(friendlyError(e, "We couldn't load customer payments. Please try again."));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [range, method, page],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data from the server
    void load();
  }, [load]);

  // New guest payments come in all day: refresh every minute.
  useEffect(() => {
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  const methods = data.by_method;
  const chosen = methods.find((m) => m.method === method) ?? null;
  const pages = Math.max(1, Math.ceil(data.count / PAGE_SIZE));
  const refundedTotal = useMemo(() => methods.reduce((s, m) => s + m.refunded, 0), [methods]);

  const pickMethod = (id: string) => {
    setMethod((cur) => (cur === id ? "" : id));
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer payments"
        description="Money guests paid by phone from the QR menu. The cashier does not take this money."
        action={
          <Button variant="ghost" onClick={() => void load(true)} disabled={refreshing}>
            <RefreshCwIcon className={cn(refreshing && "animate-spin")} />
            Refresh
          </Button>
        }
      />

      <DateFilterBar
        presets={["today", "week", "month", "all", "custom"]}
        defaultPreset="today"
        allLabel="All time"
        viewingPrefix="Showing"
        onChange={(r, meta) => {
          setRange(r);
          setRangeLabel(meta.label);
          setPage(1);
        }}
      />

      {/* Total */}
      <section className="rounded-card bg-card px-6 py-5 shadow-soft">
        <p className="text-meta text-muted-foreground">Paid by customers · {rangeLabel}</p>
        {loading ? (
          <Skeleton className="mt-2 h-10 w-40" />
        ) : (
          <>
            <p className="mt-1 text-[34px] leading-tight font-semibold tracking-[-0.02em] text-success">
              {formatETB(data.total)}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {plural(data.paid_count, "payment", "payments")}
              {data.paid_count > 0 && <> · about {formatETB(data.average)} each</>}
              {refundedTotal > 0 && <> · {plural(refundedTotal, "payment", "payments")} cancelled</>}
            </p>
          </>
        )}
      </section>

      {/* By way of paying */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-section text-foreground">By way of paying</h2>
          {method && (
            <button
              type="button"
              onClick={() => pickMethod(method)}
              className="text-sm font-semibold text-primary hover:underline">
              Show all
            </button>
          )}
        </div>

        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-32 w-full rounded-card" />
            ))}
          </div>
        ) : methods.length === 0 ? (
          <p className="rounded-card bg-card px-5 py-8 text-center text-sm text-muted-foreground shadow-soft">
            No online ways of paying are set up yet.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {methods.map((m) => {
              const active = method === m.method;
              const pct = Math.round(m.share * 100);
              return (
                <button
                  key={m.method}
                  type="button"
                  onClick={() => pickMethod(m.method)}
                  aria-pressed={active}
                  className={cn(
                    "min-w-0 rounded-card bg-card px-5 py-4 text-left shadow-soft transition-colors outline-none focus-visible:ring-4 focus-visible:ring-ring",
                    active ? "bg-primary/[0.07]" : "hover:bg-row-hover",
                  )}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate font-semibold text-foreground">{m.name}</p>
                    {!m.enabled && m.count === 0 ? (
                      <span className="shrink-0 text-meta text-muted-foreground">Not turned on</span>
                    ) : (
                      <span className="shrink-0 text-meta text-muted-foreground">{pct}%</span>
                    )}
                  </div>
                  <p className="mt-1 text-kpi leading-tight text-foreground">{formatETB(m.amount)}</p>
                  <p className="mt-0.5 text-meta text-muted-foreground">
                    {plural(m.count, "payment", "payments")}
                    {m.refunded > 0 && ` · ${m.refunded} cancelled`}
                  </p>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* List */}
      <section className="overflow-hidden rounded-card bg-card shadow-soft">
        <div className="flex items-baseline justify-between gap-3 px-5 pt-4 pb-2">
          <h2 className="text-section text-foreground">{chosen ? `${chosen.name} payments` : "All customer payments"}</h2>
          {!loading && (
            <span className="text-meta text-muted-foreground">{plural(data.count, "payment", "payments")}</span>
          )}
        </div>

        {loading ? (
          <div className="space-y-2 p-5">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : data.payments.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-14 text-center">
            <SmartphoneIcon className="size-6 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              No customer payments {rangeLabel === "All time" ? "yet" : "for this time"}.
            </p>
          </div>
        ) : (
          <>
            {/* Phones: simple rows */}
            <ul className="divide-y divide-border md:hidden">
              {data.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">
                      {p.order_id ? (
                        <Link href={`/dashboard/orders?focus=${p.order_id}`} className="hover:underline">
                          Order #{p.order_number ?? "—"}
                        </Link>
                      ) : (
                        "—"
                      )}
                      {p.table_number != null && (
                        <span className="font-normal text-muted-foreground"> · Table {p.table_number}</span>
                      )}
                    </p>
                    <p className="text-meta text-muted-foreground">
                      {p.method_name || p.payment_method} · {shortDate(p.paid_at || p.created_at)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold text-foreground">{formatETB(p.amount)}</p>
                    {String(p.status).toLowerCase() !== "paid" && <StatusBadge kind="payment" status={p.status} />}
                  </div>
                </li>
              ))}
            </ul>

            {/* Wider screens: table */}
            <table className="hidden w-full text-sm md:table">
              <thead>
                <tr className="text-left text-meta text-muted-foreground">
                  <th className="px-5 py-2 font-medium">Time</th>
                  <th className="px-5 py-2 font-medium">Order</th>
                  <th className="px-5 py-2 font-medium">Table</th>
                  <th className="px-5 py-2 font-medium">Paid with</th>
                  <th className="px-5 py-2 font-medium">Status</th>
                  <th className="px-5 py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.payments.map((p) => (
                  <tr key={p.id} className="hover:bg-row-hover">
                    <td className="px-5 py-3 text-muted-foreground">{shortDate(p.paid_at || p.created_at)}</td>
                    <td className="px-5 py-3">
                      {p.order_id ? (
                        <Link
                          href={`/dashboard/orders?focus=${p.order_id}`}
                          className="font-semibold text-primary hover:underline">
                          #{p.order_number ?? "—"}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-muted-foreground">{p.table_number ?? "—"}</td>
                    <td className="px-5 py-3 text-foreground">{p.method_name || p.payment_method}</td>
                    <td className="px-5 py-3">
                      <StatusBadge kind="payment" status={p.status} />
                    </td>
                    <td className="px-5 py-3 text-right font-semibold text-foreground">{formatETB(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {pages > 1 && (
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <span className="text-meta text-muted-foreground">
                  Page {page} of {pages}
                </span>
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>
                    <ChevronLeftIcon />
                    Back
                  </Button>
                  <Button variant="ghost" size="sm" disabled={page >= pages} onClick={() => setPage((n) => n + 1)}>
                    Next
                    <ChevronRightIcon />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
