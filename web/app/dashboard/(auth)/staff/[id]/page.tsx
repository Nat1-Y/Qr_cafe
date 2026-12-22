"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { toast } from "@/lib/i18n/toast";
import { ArrowLeftIcon, PencilIcon } from "@/components/icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { DateFilterBar } from "@/components/date-filter-bar";
import { ManageAccessAction } from "@/components/staff/manage-access-action";
import { CashierDepartmentsAction } from "@/components/staff/cashier-departments-action";
import { StorekeeperStoresAction } from "@/components/staff/store-picker";
import { StorekeeperPagesAction } from "@/components/staff/storekeeper-pages";
import { SignInQrAction } from "@/components/staff/sign-in-qr";
import { StaffFormDialog } from "@/components/staff/staff-form-dialog";
import { isCancelledOrder, isPaidOrder } from "@/components/staff/staff-activity";
import { Orders, StaffPenalties, Users } from "@/lib/resources";
import { roleLabel } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { usesSignInQr } from "@/lib/person";
import { formatETB, shortDate } from "@/lib/format";
import { formatOrderNumber } from "@/lib/utils";
import { friendlyError } from "@/lib/errors";

const SEVERITY_LABELS: Record<string, string> = {
  verbal_warning: "Spoken warning",
  written_warning: "Written warning",
  fine: "Fine",
  suspension: "Stopped from work",
  other: "Other",
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const displayName = (u: any) =>
  u?.full_name ||
  [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim() ||
  u?.name ||
  u?.username ||
  "Staff";

/**
 * One page per staff member: who they are, how they sign in, what they sold
 * in the picked dates, and their warnings and fines. Order totals follow the
 * Staff → Activity tab (cafe orders, company orders left out, cancelled
 * orders shown but never counted as money).
 */
export default function StaffPersonPage() {
  const { id } = useParams<{ id: string }>();
  const canSeePenalties = can("staff_penalty", "read");

  const [user, setUser] = useState<any>(null);
  const [userLoading, setUserLoading] = useState(true);
  const [orders, setOrders] = useState<any[]>([]);
  const [penalties, setPenalties] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);

  const loadUser = useCallback(async () => {
    try {
      setUser(await Users.get(id));
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't load this person. Please try again."));
    } finally {
      setUserLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadUser();
  }, [loadUser]);

  const loadActivity = useCallback(async () => {
    if (!range) return;
    setLoading(true);
    try {
      const orderParams: Record<string, any> = {
        type: "cafe",
        exclude_organization: "1",
        employee_id: id,
      };
      if (range.from) orderParams.date_from = range.from;
      if (range.to) orderParams.date_to = range.to;

      const penaltyParams: Record<string, any> = { employee_id: id };
      if (range.from) penaltyParams.from = range.from;
      if (range.to) penaltyParams.to = range.to;

      const [orderRows, penaltyRows] = await Promise.all([
        Orders.list(orderParams),
        canSeePenalties ? StaffPenalties.list(penaltyParams) : Promise.resolve([]),
      ]);
      const sorted = (Array.isArray(orderRows) ? orderRows : []).sort(
        (a: any, b: any) =>
          new Date(b?.created_at || 0).getTime() - new Date(a?.created_at || 0).getTime(),
      );
      setOrders(sorted);
      setPenalties(Array.isArray(penaltyRows) ? penaltyRows : []);
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't load what this person did. Please try again."));
    } finally {
      setLoading(false);
    }
  }, [id, range, canSeePenalties]);

  useEffect(() => {
    loadActivity();
  }, [loadActivity]);

  const totals = useMemo(() => {
    const t = { sold: 0, soldCount: 0, paid: 0, unpaid: 0, unpaidCount: 0, cancelled: 0, cancelledCount: 0 };
    for (const o of orders) {
      const amount = num(o.total_amount);
      if (isCancelledOrder(o)) {
        t.cancelled += amount;
        t.cancelledCount += 1;
        continue;
      }
      t.sold += amount;
      t.soldCount += 1;
      if (isPaidOrder(o)) t.paid += amount;
      else {
        t.unpaid += amount;
        t.unpaidCount += 1;
      }
    }
    return t;
  }, [orders]);

  const fineTotal = useMemo(
    () => penalties.reduce((sum, p) => sum + num(p.amount), 0),
    [penalties],
  );

  async function toggleActive() {
    setToggling(true);
    try {
      await Users.toggle(id);
      await loadUser();
    } catch (e: any) {
      toast.error(friendlyError(e));
    } finally {
      setToggling(false);
    }
  }

  const name = displayName(user);
  const facts = [
    user?.role ? roleLabel(user.role) : null,
    user?.username ? `Username: ${user.username}` : null,
    user?.phone ? `Phone: ${user.phone}` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/dashboard/staff" aria-label="Back to staff">
            <ArrowLeftIcon />
          </Link>
        </Button>
        <PageHeader
          title={userLoading ? "Loading…" : name}
          description={facts.join(" · ") || undefined}
          action={
            user ? (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={user.is_active ? "success" : "muted"}>
                  {user.is_active ? "Active" : "Not active"}
                </Badge>
                {user.role === "cashier" ? (
                  <CashierDepartmentsAction userId={id} userName={name} />
                ) : null}
                {user.role === "storekeeper" ? <StorekeeperStoresAction userId={id} userName={name} /> : null}
                {user.role === "storekeeper" ? <StorekeeperPagesAction userId={id} userName={name} /> : null}
                {user.is_active && usesSignInQr(user.role) ? <SignInQrAction userId={id} userName={name} /> : null}
                <ManageAccessAction
                  userId={id}
                  userName={name}
                  currentRole={user.role}
                  onSaved={loadUser}
                />
                <Button variant="ghost" size="sm" onClick={() => setEditOpen(true)}>
                  <PencilIcon />
                  Edit
                </Button>
                <Button variant="outline" size="sm" disabled={toggling} onClick={toggleActive}>
                  {user.is_active ? "Turn off" : "Turn on"}
                </Button>
              </div>
            ) : undefined
          }
        />
      </div>

      <StaffFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        editing={user ? { ...user, full_name: name } : null}
        onSaved={loadUser}
      />

      {!userLoading && !user ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          This person was not found.
        </p>
      ) : (
        <>
          <DateFilterBar
            viewingPrefix="Showing:"
            onChange={(r) => setRange({ from: r.from ?? "", to: r.to ?? "" })}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              title="Sold"
              value={formatETB(totals.sold)}
              subtitle={`${totals.soldCount} orders`}
            />
            <StatCard
              title="Paid"
              value={formatETB(totals.paid)}
              subtitle={`${totals.soldCount - totals.unpaidCount} orders`}
              variant="success"
            />
            <StatCard
              title="Not paid yet"
              value={formatETB(totals.unpaid)}
              subtitle={`${totals.unpaidCount} orders`}
              variant={totals.unpaid > 0 ? "destructive" : "default"}
            />
            <StatCard
              title="Cancelled"
              value={totals.cancelledCount}
              subtitle={`${formatETB(totals.cancelled)} not counted`}
              variant={totals.cancelledCount > 0 ? "warning" : "default"}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Orders</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {loading ? (
                <div className="space-y-3 p-6">
                  {[...Array(4)].map((_, i) => (
                    <Skeleton key={i} className="h-10 w-full" />
                  ))}
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Order #</TableHead>
                      <TableHead>Table</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Payment</TableHead>
                      <TableHead>Time</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {orders.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                          No orders in these dates.
                        </TableCell>
                      </TableRow>
                    ) : (
                      orders.map((o) => (
                        <TableRow key={o.id}>
                          <TableCell className="font-semibold">{formatOrderNumber(o)}</TableCell>
                          <TableCell>{o.table_number ?? "—"}</TableCell>
                          <TableCell
                            className={`text-right font-medium ${
                              isCancelledOrder(o) ? "text-muted-foreground line-through" : ""
                            }`}>
                            {formatETB(num(o.total_amount))}
                          </TableCell>
                          <TableCell>
                            <StatusBadge kind="order" status={String(o.status || "pending")} />
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                isCancelledOrder(o) ? "muted" : isPaidOrder(o) ? "success" : "secondary"
                              }>
                              {isCancelledOrder(o)
                                ? "Cancelled"
                                : isPaidOrder(o)
                                  ? "Paid"
                                  : "Not paid yet"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {o.created_at ? new Date(o.created_at).toLocaleString() : "—"}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {canSeePenalties ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  Warnings &amp; fines
                  {penalties.length > 0 ? (
                    <span className="ml-2 text-sm font-normal text-muted-foreground">
                      {penalties.length} · {formatETB(fineTotal)}
                    </span>
                  ) : null}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>How serious</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>By</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {penalties.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                          No warnings or fines in these dates.
                        </TableCell>
                      </TableRow>
                    ) : (
                      penalties.map((p) => (
                        <TableRow key={p.id}>
                          <TableCell>{shortDate(p.occurred_at)}</TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                p.severity === "fine" || p.severity === "suspension"
                                  ? "destructive"
                                  : p.severity === "written_warning"
                                    ? "warning"
                                    : "muted"
                              }>
                              {SEVERITY_LABELS[p.severity] ?? p.severity}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-muted-foreground">{p.reason}</TableCell>
                          <TableCell className="text-right font-medium">
                            {p.amount != null ? formatETB(num(p.amount)) : "—"}
                          </TableCell>
                          <TableCell>{p.recorded_by_name || "—"}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
