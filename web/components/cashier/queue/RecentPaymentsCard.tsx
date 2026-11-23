"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { ChevronDown, ChevronUp } from "@/components/icons";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { formatETB, humanize } from "@/lib/format";
import { prettyDept } from "@/lib/cashier/queue";

function clockTime(iso: unknown): string {
  const d = new Date(iso as string);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Payments the till took today/yesterday; tap one for its details. */
export function RecentPaymentsCard({
  payments,
  dayLabel,
  deptLabels,
}: {
  payments: any[];
  dayLabel: string;
  deptLabels: Record<string, string>;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-section text-foreground">Recent payments</h2>
        <p className="text-meta text-muted-foreground">Taken {dayLabel}.</p>
      </div>
      {payments.length === 0 ? (
        <p className="px-5 py-12 text-center text-sm text-muted-foreground">No payments yet.</p>
      ) : (
        <ul className="max-h-[36rem] divide-y divide-border overflow-y-auto">
          {payments.map((p) => {
            const open = expanded.has(p.id);
            const dept = String(p?.meta?.department || "").trim().toLowerCase();
            return (
              <li key={p.id} className="px-5 py-3 transition-colors hover:bg-row-hover">
                <div className="flex items-start justify-between gap-3">
                  <button type="button" onClick={() => toggle(p.id)} aria-expanded={open} className="min-w-0 text-left">
                    <p className="flex items-center gap-1 font-semibold text-foreground">
                      {p.order_number != null ? `#${p.order_number}` : "Payment"}
                      <span className="font-normal text-muted-foreground">· {humanize(p.payment_method)}</span>
                      {open ? (
                        <ChevronUp className="size-3.5 text-muted-foreground" />
                      ) : (
                        <ChevronDown className="size-3.5 text-muted-foreground" />
                      )}
                    </p>
                    <p className="text-meta text-muted-foreground">
                      {clockTime(p.paid_at || p.created_at)}
                      {dept ? ` · ${prettyDept(dept, deptLabels)}` : ""}
                    </p>
                  </button>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="font-semibold text-foreground">{formatETB(p.amount)}</span>
                    <StatusBadge kind="payment" status={p.status} />
                  </div>
                </div>
                {open ? (
                  <dl className="mt-2 space-y-1 border-t border-dashed border-border pt-2 text-meta">
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Order</dt>
                      <dd className="text-foreground">#{p.order_number ?? p.order_id ?? "—"}</dd>
                    </div>
                    {p.table_number != null ? (
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Table</dt>
                        <dd className="text-foreground">{p.table_number}</dd>
                      </div>
                    ) : null}
                    {p.processed_by_name ? (
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">By</dt>
                        <dd className="text-foreground">{p.processed_by_name}</dd>
                      </div>
                    ) : null}
                  </dl>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
