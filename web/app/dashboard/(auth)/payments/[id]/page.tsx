"use client";

import { t } from "@/lib/i18n";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeftIcon, ExternalLinkIcon, TriangleAlertIcon } from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { Orders, Payments } from "@/lib/resources";
import { formatETB, shortDate, humanize } from "@/lib/format";
import { formatOrderNumber, uuidToDisplayId } from "@/lib/utils";
import { StatusBadge } from "@/components/status-badge";
import { friendlyError } from "@/lib/errors";

type OrderItem = {
  id: string;
  name?: string | null;
  menu_item_name?: string | null;
  quantity: number;
  unit_price?: number | null;
  subtotal?: number | null;
};

type Order = {
  id: string;
  order_number?: number | null;
  type?: string | null;
  status?: string | null;
  payment_status?: string | null;
  total_amount?: number | null;
  table_number?: number | null;
  employee_name?: string | null;
  employee_role?: string | null;
  notes?: string | null;
  created_at?: string;
  items?: OrderItem[];
};

type Payment = {
  id: string;
  order_id: string | null;
  amount: number | null;
  payment_method: string | null;
  status: string | null;
  processed_by_name?: string | null;
  order_type?: string | null;
  table_number?: number | null;
  paid_at?: string | null;
  created_at: string;
  // Set when the till sent a different amount than the order's total at
  // payment time. The `amount` above is always the corrected order total —
  // this is only a record of what was originally sent.
  meta?: {
    amount_mismatch?: boolean;
    client_sent_amount?: number;
    order_total_at_payment?: number;
  } | null;
};

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </>
  );
}

export default function PaymentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Payments.get(id)
      .then(async (p: Payment) => {
        if (!active) return;
        setPayment(p);
        if (p?.order_id) {
          const o = await Orders.get(p.order_id).catch(() => null);
          if (active) setOrder(o);
        }
      })
      .catch((e: any) => toast.error(friendlyError(e)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payment details"
        description={t("Payment #{uuidToDisplayId}", { uuidToDisplayId: uuidToDisplayId(id) })}
        action={
          <Button asChild variant="outline">
            <Link href="/dashboard/payments">
              <ArrowLeftIcon />
              Back to payments
            </Link>
          </Button>
        }
      />

      {loading ? (
        <div className="grid gap-6 md:grid-cols-2">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      ) : !payment ? (
        <p className="text-muted-foreground text-sm">We couldn&apos;t find this payment. It may have been deleted.</p>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Payment</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <Row
                  label="Payment number"
                  value={`#${uuidToDisplayId(payment.id)}`}
                />
                <Row label="Amount" value={formatETB(payment.amount)} />
                <Row
                  label="Paid with"
                  value={humanize(payment.payment_method)}
                />
                <Row
                  label="Status"
                  value={
                    <Badge
                      variant={payment.status === "paid" ? "success" : "muted"}>
                      {humanize(payment.status)}
                    </Badge>
                  }
                />
                <Row label="Taken by" value={payment.processed_by_name ?? "—"} />
                <Row label="Created" value={shortDate(payment.created_at)} />
                {payment.paid_at && (
                  <Row label="Paid at" value={shortDate(payment.paid_at)} />
                )}
              </dl>

              {payment.meta?.amount_mismatch && (
                <div className="mt-4 flex items-start gap-2 rounded-md border border-warning/30 bg-warning-soft p-3 text-sm text-warning">
                  <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
                  <div>
                    <p className="font-medium">Amount didn&apos;t match</p>
                    <p className="text-warning">{t("The till sent {amount}, but the order total was {amount2}. We saved the order total.", { amount: formatETB(payment.meta.client_sent_amount ?? null), amount2: formatETB(payment.meta.order_total_at_payment ?? null) })}</p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Order</CardTitle>
              {payment.order_id && (
                <Button asChild variant="ghost" size="sm">
                  <Link href="/dashboard/orders">
                    Orders
                    <ExternalLinkIcon />
                  </Link>
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {!payment.order_id ? (
                <p className="text-muted-foreground text-sm">
                  This payment isn&apos;t for an order.
                </p>
              ) : !order ? (
                <p className="text-muted-foreground text-sm">
                  We couldn&apos;t load this order. Please try again.
                </p>
              ) : (
                <div className="space-y-4">
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                    <Row label="Order" value={formatOrderNumber(order)} />
                    <Row
                      label="Type"
                      value={humanize(order.type)}
                    />
                    <Row
                      label="Table"
                      value={
                        order.table_number != null
                          ? `Table ${order.table_number}`
                          : "—"
                      }
                    />
                    <Row
                      label="Ordered by"
                      value={order.employee_name ?? "—"}
                    />
                    <Row
                      label="Status"
                      value={order.status ? <StatusBadge kind="order" status={order.status} /> : "—"}
                    />
                    <Row label="Order total" value={formatETB(order.total_amount)} />
                  </dl>

                  <div className="rounded-md border">
                    <div className="bg-muted/50 text-muted-foreground grid grid-cols-[1fr_auto_auto] gap-3 px-3 py-2 text-xs font-medium">
                      <span>Item</span>
                      <span className="text-right">How many</span>
                      <span className="text-right">Subtotal</span>
                    </div>
                    {(order.items ?? []).length === 0 ? (
                      <div className="text-muted-foreground px-3 py-4 text-center text-sm">
                        No items on this order.
                      </div>
                    ) : (
                      (order.items ?? []).map((it) => (
                        <div
                          key={it.id}
                          className="grid grid-cols-[1fr_auto_auto] gap-3 border-t px-3 py-2 text-sm">
                          <span>{it.name ?? it.menu_item_name ?? "Item"}</span>
                          <span className="text-right tabular-nums">×{it.quantity}</span>
                          <span className="text-right tabular-nums">
                            {formatETB(it.subtotal ?? (it.unit_price ?? 0) * it.quantity)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  {order.notes && (
                    <p className="text-sm">
                      <span className="text-muted-foreground">Notes: </span>
                      {order.notes}
                    </p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
