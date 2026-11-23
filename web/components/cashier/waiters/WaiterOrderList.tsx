"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Clock, MapPin } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatETB, orderPlaceLabel } from "@/lib/format";
import { itemsPreview } from "@/lib/cashier/queue";
import { orderPaidState } from "./stats";

function clockTime(iso: unknown): string {
  const d = new Date(iso as string);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** The waiter's latest 12 orders in the picked dates. */
export function WaiterOrderList({ orders }: { orders: any[] }) {
  const latest = orders
    .slice()
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 12);
  return (
    <Card className="flex flex-col overflow-hidden">
      <CardHeader className="pb-3 border-b">
        <CardTitle>Order list</CardTitle>
        <CardDescription>Orders in this time</CardDescription>
      </CardHeader>
      <CardContent className="pt-5 space-y-3">
        {latest.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted-foreground">No orders in this range</div>
        ) : (
          latest.map((o) => {
            const { cancelled, paid, status } = orderPaidState(o);
            const label = cancelled ? "cancelled" : paid ? "paid" : status || o.status || "pending";
            const preview = itemsPreview(o.items);
            return (
              <div
                key={o.id}
                className={`flex items-start justify-between gap-3 rounded-xl border p-3 ${cancelled ? "opacity-60 bg-destructive/5" : "bg-muted/10"}`}>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <MapPin className="h-3 w-3 text-primary" />
                    {orderPlaceLabel(o)}
                    <span className="font-medium text-muted-foreground">#{o.order_number ?? "—"}</span>
                  </p>
                  {preview ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{preview}</p> : null}
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {clockTime(o.created_at)}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className="text-xs font-semibold text-foreground">{formatETB(Number(o?.total_amount) || 0)}</span>
                  <Badge variant={label === "paid" ? "success" : label === "cancelled" ? "destructive" : "warning"}>
                    {label}
                  </Badge>
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
