"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { EyeIcon, TriangleAlertIcon } from "@/components/icons";
import { Segmented } from "@/components/segmented";
import { DateFilterBar, periodFromParams } from "@/components/date-filter-bar";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import { DataTable, type Column, type SortState } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatCards, type StatCard } from "@/components/stat-cards";
import { Payments } from "@/lib/resources";
import { formatETB, shortDate, humanize } from "@/lib/format";
import { uuidToDisplayId } from "@/lib/utils";
import { StatusBadge } from "@/components/status-badge";
import { friendlyError } from "@/lib/errors";

type Payment = {
  id: string;
  order_id: string | null;
  order_number: number | null;
  amount: number | null;
  payment_method: string | null;
  status: string | null;
  paid_at: string | null;
  created_at: string;
  // Set when the till sent a different amount than the order's total at
  // payment time — the amount actually recorded is always the order's true
  // total (see backend payment.service.create / order.service.syncPayment),
  // this is only a record of the disagreement.
  meta?: {
    amount_mismatch?: boolean;
    client_sent_amount?: number;
    order_total_at_payment?: number;
  } | null;
};

// The backend serializes paid_at/created_at as the payment's *order* created
// time (so every interface dates a payment by its order, not when the money was
// taken — the true times are on actual_paid_at/payment_created_at).
const paymentDate = (r: Payment) => r.paid_at || r.created_at;

const columns: Column<Payment>[] = [
  { key: "id", label: "Payment", render: (r) => <span className="text-xs">#{uuidToDisplayId(r.id)}</span> },
  {
    key: "order_number",
    label: "Order",
    sortable: true,
    render: (r) =>
      r.order_id ? (
        <Link
          href={`/dashboard/orders?focus=${r.order_id}`}
          className="font-semibold text-primary hover:underline"
        >
          #{r.order_number ?? "—"}
        </Link>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    key: "amount",
    label: "Amount",
    sortable: true,
    render: (r) =>
      r.meta?.amount_mismatch ? (
        <span
          className="inline-flex items-center gap-1.5 text-warning"
          title={`The till sent ${formatETB(r.meta.client_sent_amount ?? null)}, but the order total was ${formatETB(
            r.meta.order_total_at_payment ?? null,
          )}. We saved the order total.`}
        >
          <TriangleAlertIcon className="size-3.5 shrink-0" />
          {formatETB(r.amount)}
        </span>
      ) : (
        formatETB(r.amount)
      ),
  },
  { key: "payment_method", label: "Paid with", render: (r) => humanize(r.payment_method) },
  { key: "status", label: "Status", render: (r) => <StatusBadge kind="payment" status={r.status} /> },
  { key: "paid_at", label: "Date", render: (r) => shortDate(paymentDate(r)) },
];

const PAGE_SIZE = 25;

// One quiet switch instead of separate Status and Problems lists.
type Show = "all" | "paid" | "cancelled" | "mismatch";
const SHOW_OPTIONS: { value: Show; label: string }[] = [
  { value: "all", label: "All" },
  { value: "paid", label: "Paid" },
  { value: "cancelled", label: "Cancelled" },
  { value: "mismatch", label: "Amount didn't match" },
];

// Reading ?date= (sent by the Daily work cards) needs a Suspense boundary.
export default function PaymentsPage() {
  return (
    <Suspense>
      <PaymentsView />
    </Suspense>
  );
}

function PaymentsView() {
  const dates = periodFromParams(useSearchParams());
  const [rows, setRows] = useState<Payment[]>([]);
  const [count, setCount] = useState(0);
  const [serverStats, setServerStats] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [period, setPeriod] = useState("Today");
  const [dateFrom, setDateFrom] = useState<string | undefined>();
  const [dateTo, setDateTo] = useState<string | undefined>();
  const [sort, setSort] = useState<SortState | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const reload = useCallback(() => {
    setLoading(true);
    const params: Record<string, any> = { page: page + 1, limit: PAGE_SIZE };
    if (debouncedSearch) params.search = debouncedSearch;
    if (show === "paid" || show === "cancelled") params.status = show;
    if (show === "mismatch") params.amount_mismatch = "true";
    // Customer phone payments live on their own page (Customer payments).
    params.channel = "staff";
    if (dateFrom) params.date_from = dateFrom;
    if (dateTo) params.date_to = dateTo;
    if (sort) {
      params.sort_by = sort.key;
      params.sort_dir = sort.dir;
    }
    return Payments.page<Payment>(params)
      .then((res) => {
        setRows(res.rows);
        setCount(res.count);
        setServerStats(res.stats);
      })
      .catch((e: any) => toast.error(friendlyError(e)))
      .finally(() => setLoading(false));
  }, [page, debouncedSearch, show, dateFrom, dateTo, sort]);

  useEffect(() => {
    reload();
  }, [reload]);

  // Stats come from the server over the whole filtered window, not just the page.
  const cards: StatCard[] = useMemo(() => {
    const collected = serverStats.collected ?? 0;
    const paidCount = serverStats.paid_count ?? 0;
    const mismatch = serverStats.mismatch_count ?? 0;
    const list: StatCard[] = [
      {
        label: "Money in",
        value: formatETB(collected),
        hint: `${paidCount} paid`,
        valueClass: "text-success",
      },
      { label: "Payments", value: serverStats.total_payments ?? 0 },
      { label: "Average payment", value: formatETB(serverStats.avg ?? 0), hint: "Paid only" },
    ];
    // Only shown when there is a problem to look at.
    if (mismatch > 0)
      list.push({
        label: "Amount didn't match",
        value: mismatch,
        hint: "Till amount was not the order total",
        valueClass: "text-warning",
      });
    return list;
  }, [serverStats]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Money in"
        description={`${period} · Money your staff took. Phone payments are on Customer payments.`}
      />

      <StatCards
        cards={cards}
        loading={loading}
        className={cards.length > 3 ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-4" : "grid gap-3 sm:grid-cols-3"}
      />

      <div className="space-y-3">
        <DateFilterBar
          inline
          {...dates}
          onChange={(range, meta) => {
            setPage(0);
            setDateFrom(range.from);
            setDateTo(range.to);
            setPeriod(meta.label);
          }}
        />
        <Segmented
          aria-label="Show"
          value={show}
          onChange={(v) => {
            setPage(0);
            setShow(v);
          }}
          options={SHOW_OPTIONS}
        />
      </div>

      <DataTable<Payment>
        columns={columns}
        rows={rows}
        loading={loading}
        searchPlaceholder="Search payments…"
        server={{
          total: count,
          page,
          pageSize: PAGE_SIZE,
          onPageChange: setPage,
          onSearchChange: setSearch,
          onSortChange: (s) => {
            setPage(0);
            setSort(s);
          },
        }}
        rowActions={(r) => (
          <Button asChild variant="outline" size="sm">
            <Link href={`/dashboard/payments/${r.id}`}>
              <EyeIcon />
              View
            </Link>
          </Button>
        )}
      />
    </div>
  );
}
