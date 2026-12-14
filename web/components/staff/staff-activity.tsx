"use client";

import { t } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";
import { Users, DollarSign, TrendingDown, Eye } from "@/components/icons";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StatCard } from "@/components/stat-card";
import { DateFilterBar } from "@/components/date-filter-bar";
import { formatETB, humanize } from "@/lib/format";
import { StatusBadge } from "@/components/status-badge";
import { formatOrderNumber } from "@/lib/utils";
import { Orders, Users as UsersResource } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";

const LIVE_ORDER_TYPE = "cafe";

interface EmployeeSummary {
  employee_id: string;
  employee_name: string;
  orders_total: number;
  paid_total: number;
  unpaid_total: number;
  orders_count: number;
  payments_count: number;
  last_order_at?: string | null;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const isCancelledOrder = (order: any) =>
  String(order?.status || "").trim().toLowerCase() === "cancelled";

export const isPaidOrder = (order: any) =>
  String(order?.payment_status || "").trim().toLowerCase() === "paid" ||
  String(order?.status || "").trim().toLowerCase() === "paid";

const getEmployeeId =(order: any): string | null => {
  const candidate = order?.employee_id ?? order?.waiter_id ?? order?.created_by_id;
  if (candidate == null) return null;
  const id = String(candidate).trim();
  return id ? id : null;
};

const getEmployeeName = (user: any) => {
  const name = [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim();
  return name || user?.full_name || user?.name || user?.username || "Staff member";
};

export function StaffActivity() {
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState("all");
  const [employees, setEmployees] = useState<EmployeeSummary[]>([]);
  const [liveOrders, setLiveOrders] = useState<any[]>([]);
  const [detailOrder, setDetailOrder] = useState<any>(null);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      // Organization orders settle on their own credit ledger, not as cash an
      // employee collected — never count them toward per-employee totals.
      const orderParams: Record<string, any> = {
        type: LIVE_ORDER_TYPE,
        exclude_organization: "1",
      };
      if (dateFrom) orderParams.date_from = dateFrom;
      if (dateTo) orderParams.date_to = dateTo;

      const [users, rawOrders] = await Promise.all([
        UsersResource.list(),
        Orders.list(orderParams),
      ]);

      const usersById = new Map<string, any>();
      for (const u of Array.isArray(users) ? users : []) {
        const id = u?.id != null ? String(u.id).trim() : "";
        if (id) usersById.set(id, u);
      }

      const normalized = (Array.isArray(rawOrders) ? rawOrders : [])
        .map((order: any) => {
          const employeeId = getEmployeeId(order);
          if (!employeeId) return null;
          const user = usersById.get(employeeId);
          return {
            ...order,
            id: String(order?.id ?? ""),
            employee_id: employeeId,
            employee_name: order?.employee_name || getEmployeeName(user),
            total_amount: num(order?.total_amount),
            status: String(order?.status || "pending"),
            payment_status: order?.payment_status ? String(order.payment_status) : null,
            type: String(order?.type || LIVE_ORDER_TYPE),
            table_number: order?.table_number ?? null,
            created_at: order?.created_at ?? null,
          };
        })
        .filter(Boolean) as any[];

      const summaryByEmployee = new Map<string, EmployeeSummary>();
      for (const order of normalized) {
        const existing = summaryByEmployee.get(order.employee_id) || {
          employee_id: order.employee_id,
          employee_name: order.employee_name || "Staff member",
          orders_total: 0,
          paid_total: 0,
          unpaid_total: 0,
          orders_count: 0,
          payments_count: 0,
          last_order_at: null,
        };

        // A cancelled order was never sold and is never owed: keep it in the
        // order list but out of every money total.
        if (!isCancelledOrder(order)) {
          existing.orders_total += num(order.total_amount);
          existing.orders_count += 1;
          if (isPaidOrder(order)) {
            existing.paid_total += num(order.total_amount);
            existing.payments_count += 1;
          } else {
            existing.unpaid_total += num(order.total_amount);
          }
        }

        if (order.created_at) {
          const cur = existing.last_order_at ? new Date(existing.last_order_at).getTime() : 0;
          const next = new Date(order.created_at).getTime();
          if (!cur || next >= cur) existing.last_order_at = order.created_at;
        }

        summaryByEmployee.set(order.employee_id, existing);
      }

      const list = Array.from(summaryByEmployee.values()).sort((a, b) => {
        if (b.orders_count !== a.orders_count) return b.orders_count - a.orders_count;
        return b.orders_total - a.orders_total;
      });

      setEmployees(list);
      setLiveOrders(normalized);
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't load staff orders. Please try again."));
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo]);

  useEffect(() => {
    reload();
  }, [reload]);

  const allSummary = useMemo(
    () =>
      employees.reduce(
        (acc, e) => {
          acc.orders_total += num(e.orders_total);
          acc.paid_total += num(e.paid_total);
          acc.unpaid_total += num(e.unpaid_total);
          acc.orders_count += num(e.orders_count);
          acc.payments_count += num(e.payments_count);
          return acc;
        },
        { orders_total: 0, paid_total: 0, unpaid_total: 0, orders_count: 0, payments_count: 0 },
      ),
    [employees],
  );

  const selectedEmployee = useMemo(
    () => (selectedId !== "all" ? employees.find((e) => e.employee_id === selectedId) : null),
    [employees, selectedId],
  );

  const activeSummary = selectedEmployee || allSummary;

  const detailOrders = useMemo(() => {
    if (selectedId === "all") return [];
    return liveOrders
      .filter((o) => String(o.employee_id) === selectedId)
      .sort(
        (a, b) =>
          new Date(b?.created_at || 0).getTime() - new Date(a?.created_at || 0).getTime(),
      );
  }, [liveOrders, selectedId]);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="space-y-2">
            <Label>Staff</Label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="h-10 rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50 w-full sm:w-72">
              <option value="all">All staff</option>
              {employees.map((e) => (
                <option key={e.employee_id} value={e.employee_id}>
                  {e.employee_name}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full space-y-2 sm:w-auto">
            <Label>Date range</Label>
            <DateFilterBar
              viewingPrefix="Showing:"
              onChange={(range) => {
                setDateFrom(range.from ?? "");
                setDateTo(range.to ?? "");
              }}
            />
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          title="Orders total"
          value={formatETB(activeSummary.orders_total)}
          subtitle={t("{orders_count} orders", { orders_count: activeSummary.orders_count })}
          icon={<Users className="size-5" />}
        />
        <StatCard
          title="Paid total"
          value={formatETB(activeSummary.paid_total)}
          subtitle={t("{payments_count} payments", { payments_count: activeSummary.payments_count })}
          icon={<DollarSign className="size-5" />}
          variant="success"
        />
        <StatCard
          title="Not paid yet"
          value={formatETB(activeSummary.unpaid_total)}
          subtitle="Still owed"
          icon={<TrendingDown className="size-5" />}
          variant="destructive"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Staff summary</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-3 p-6">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Staff</TableHead>
                  <TableHead className="text-right">Orders total</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Not paid yet</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {employees.length > 0 ? (
                  employees.map((e) => (
                    <TableRow
                      key={e.employee_id}
                      className="cursor-pointer"
                      onClick={() => setSelectedId(e.employee_id)}
                      data-state={e.employee_id === selectedId ? "selected" : undefined}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/dashboard/staff/${e.employee_id}`}
                          onClick={(ev) => ev.stopPropagation()}
                          className="hover:text-primary hover:underline">
                          {e.employee_name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right">{formatETB(e.orders_total)}</TableCell>
                      <TableCell className="text-right font-medium text-success">
                        {formatETB(e.paid_total)}
                      </TableCell>
                      <TableCell className="text-destructive text-right font-medium">
                        {formatETB(e.unpaid_total)}
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="text-muted-foreground py-10 text-center text-sm">
                      No staff orders yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {selectedId !== "all" && (
        <Card>
          <CardHeader>
            <CardTitle>Latest orders</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order #</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Table</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-center">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detailOrders.length > 0 ? (
                  detailOrders.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell className="font-semibold">{formatOrderNumber(o)}</TableCell>
                      <TableCell>{humanize(o.type)}</TableCell>
                      <TableCell>{o.table_number ?? "N/A"}</TableCell>
                      <TableCell className="text-right font-medium">
                        {formatETB(o.total_amount)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge kind="order" status={o.status} />
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            isCancelledOrder(o) ? "muted" : isPaidOrder(o) ? "success" : "secondary"
                          }>
                          {isCancelledOrder(o) ? "Cancelled" : isPaidOrder(o) ? "Paid" : "Not paid yet"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {o.created_at ? new Date(o.created_at).toLocaleString() : "—"}
                      </TableCell>
                      <TableCell className="text-center">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          onClick={() => setDetailOrder(o)}>
                          <Eye />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="text-muted-foreground py-10 text-center text-sm">
                      This person has no orders yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Dialog open={!!detailOrder} onOpenChange={(open) => !open && setDetailOrder(null)}>
        <DialogContent side="right">
          <DialogHeader>
            <DialogTitle>{t("Order {value}", { value: detailOrder ? formatOrderNumber(detailOrder) : "" })}</DialogTitle>
            <DialogDescription>
              {detailOrder?.employee_name} ·{" "}
              {detailOrder?.created_at
                ? new Date(detailOrder.created_at).toLocaleString()
                : ""}
            </DialogDescription>
          </DialogHeader>
          {detailOrder && (
            <div className="space-y-3">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">How many</TableHead>
                    <TableHead className="text-right">Subtotal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(Array.isArray(detailOrder.items) ? detailOrder.items : []).map(
                    (it: any, i: number) => (
                      <TableRow key={i}>
                        <TableCell>{it?.menu_item_name || it?.name || "Item"}</TableCell>
                        <TableCell className="text-right">{it?.quantity ?? 1}</TableCell>
                        <TableCell className="text-right">
                          {formatETB(Number(it?.subtotal ?? it?.unit_price ?? it?.price ?? 0))}
                        </TableCell>
                      </TableRow>
                    ),
                  )}
                </TableBody>
              </Table>
              <div className="flex items-center justify-between border-t pt-3 text-sm font-semibold">
                <span>Total</span>
                <span>{formatETB(detailOrder.total_amount)}</span>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
