"use client";

import { t } from "@/lib/i18n";
import { useCallback } from "react";
import { toast } from "@/lib/i18n/toast";
import { BellRingIcon, CheckIcon, PrinterIcon, QrCodeIcon, ReceiptTextIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { playChime, qrOrderInfo, timeAgo, useQrStaffFeed, type AssistRequest, type OrderReady, type PushedOrder, type StaffAuth } from "@/lib/staff/qr-live";
import { announce } from "@/lib/notify/alert-sound";

/**
 * Guest requests ("Call waiter", "Ask for the bill") as dismissible alerts,
 * plus a chime + toast for every new QR order. Drop into any staff screen.
 */
export function QrStaffAlerts({
  auth,
  onNewQrOrder,
  forWaiterId,
  className,
}: {
  auth: StaffAuth;
  onNewQrOrder?: () => void;
  /** Waiter app: only tables assigned to this waiter. Leave out (cashier) to see every table. */
  forWaiterId?: string | null;
  className?: string;
}) {
  const isMine = useCallback(
    (waiterId: string | null | undefined) => {
      if (forWaiterId === undefined) return true; // cashier: every table
      return !!forWaiterId && waiterId != null && String(waiterId) === forWaiterId;
    },
    [forWaiterId],
  );
  const handleOrder = useCallback(
    (order: PushedOrder) => {
      if (!isMine(order.waiter_id)) return;
      const where = order.table_number != null ? `Table ${order.table_number}` : "a table";
      playChime();
      const who = order.employee_name ? ` · ${order.employee_name}` : "· no waiter";
      toast.info(`New QR order #${order.order_number ?? ""} from ${where}${who}`, { duration: 6000 });
      onNewQrOrder?.();
    },
    [onNewQrOrder, isMine],
  );
  const alertFor = useCallback((r: AssistRequest) => isMine(r.waiter_id), [isMine]);
  // Kitchen/bar tablet: "Ready" rings the order's own waiter.
  const handleReady = useCallback(
    (r: OrderReady) => {
      const waiter = String(r.waiter_id ?? "");
      // No waiter on the order: the cashiers hear it.
      if (forWaiterId === undefined ? waiter : !forWaiterId || waiter !== forWaiterId) return;
      announce("normal");
      const where = r.table_number != null ? t("Table {n}", { n: r.table_number }) : "";
      toast.success(
        r.order_number != null ? t("Order #{n} is ready", { n: r.order_number }) : t("An order is ready"),
        { description: [where, r.screen_name].filter(Boolean).join(" · "), duration: 10000 },
      );
    },
    [forWaiterId],
  );
  const { requests: allRequests, dismiss } = useQrStaffFeed(auth, handleOrder, alertFor, handleReady);
  const requests = allRequests.filter((r) => isMine(r.waiter_id));

  if (requests.length === 0) return null;
  return (
    <section aria-label="Guest requests" aria-live="polite" className={cn("space-y-2", className)}>
      {requests.map((r) => {
        const bill = r.type === "request_bill";
        const Icon = bill ? ReceiptTextIcon : BellRingIcon;
        return (
          <div
            key={r.id}
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-card border border-warning/40 bg-warning-soft px-4 py-3 text-warning">
            <Icon className="size-5 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 text-sm">
              <span className="font-semibold">{t("Table {table_number}{value}", { table_number: r.table_number, value: r.table_label ? ` (${r.table_label})` : "" })}</span>
              {r.waiter_name ? ` · ${t("{name}'s table", { name: r.waiter_name })}` : ""}{" "}
              {bill ? t("is asking for the bill") : t("is calling a waiter")}
              {r.order_numbers.length ? ` · ${t("order {numbers}", { numbers: r.order_numbers.map((n) => `#${n}`).join(", ") })}` : ""}
              <span className="ml-1 opacity-80">· {timeAgo(r.created_at)}</span>
            </p>
            <Button size="sm" variant="outline" onClick={() => void dismiss(r.id)}>
              <CheckIcon /> On it
            </Button>
          </div>
        );
      })}
    </section>
  );
}

/** "QR · Table 7", guest name, not-printed and waiting-to-accept badges for one order. */
export function QrOrderBadges({
  order,
  onAccept,
}: {
  order: { source?: unknown; meta?: unknown; table_number?: number | null; employee_name?: string | null };
  onAccept?: () => void;
}) {
  const info = qrOrderInfo(order);
  if (!info.isQr) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5">
      <Badge variant="info">
        <QrCodeIcon aria-hidden />
        QR{order.table_number != null ? ` · Table ${order.table_number}` : ""}
      </Badge>
      {/* The waiter's name is on the line below; only flag tables nobody is assigned to. */}
      {info.waiterName ? null : <Badge variant="warning">No waiter</Badge>}
      {info.awaitingAccept ? (
        <>
          <Badge variant="warning">Waiting for you to accept</Badge>
          {onAccept ? (
            <Button size="xs" onClick={onAccept}>
              Accept
            </Button>
          ) : null}
        </>
      ) : info.notPrinted ? (
        <Badge variant="warning">
          <PrinterIcon aria-hidden />
          Not printed yet
        </Badge>
      ) : null}
    </span>
  );
}
