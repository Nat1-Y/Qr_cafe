"use client";

import { t } from "@/lib/i18n";
import { CheckIcon, ChefHatIcon, MessageSquareTextIcon, QrCodeIcon, Undo2Icon } from "@/components/icons";
import { lateness, minutesSince, placeOf, type ScreenOrder, type ScreenStatus } from "@/lib/screens";
import { cn } from "@/lib/utils";

const LATE_BAND = {
  fine: "bg-success/15 text-success",
  hurry: "bg-amber-100 text-amber-800",
  late: "bg-destructive/15 text-destructive",
};

/** "5 min", "1 h 10 min". */
export function minutesText(m: number): string {
  if (m < 1) return t("Just now");
  if (m < 60) return t("{n} min", { n: m });
  return t("{h} h {m} min", { h: Math.floor(m / 60), m: m % 60 });
}

/**
 * One order on the kitchen/bar tablet: big and easy to read from a step away.
 * One big button moves it on: Start → Ready.
 */
export function OrderCard({
  order,
  now,
  fresh,
  busy,
  onMove,
}: {
  order: ScreenOrder;
  now: number;
  /** Just came in: it glows for a few seconds. */
  fresh: boolean;
  /** Just tapped: a second tap right away is a slip and is ignored. */
  busy: boolean;
  onMove: (to: ScreenStatus) => void;
}) {
  const place = placeOf(order);
  // Always the time since the order came in: the same clock as the colour.
  const waited = minutesSince(order.created_at, now);
  const late = order.status === "ready" ? "fine" : lateness(waited);
  const todo = order.items.filter((i) => !i.done);
  const total = todo.reduce((s, i) => s + i.quantity, 0);

  return (
    <li
      className={cn(
        "flex flex-col overflow-hidden rounded-card bg-card shadow-sm transition-shadow",
        fresh && "shadow-xl ring-4 ring-primary",
        order.status === "ready" && "opacity-80",
      )}>
      {/* Head: number, place, how long */}
      <div className={cn("flex items-start gap-3 px-4 py-3", LATE_BAND[late])}>
        <div className="min-w-0 flex-1">
          <p className="truncate text-2xl leading-tight font-bold">
            {place.n != null ? t(place.key, { n: place.n }) : t(place.key)}
          </p>
          <p className="truncate text-sm font-medium opacity-80">
            {order.order_number != null ? `#${order.order_number}` : ""}
            {order.waiter_name ? ` · ${order.waiter_name}` : ""}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xl font-bold tabular-nums">{minutesText(waited)}</p>
          {order.qr ? (
            <p className="flex items-center justify-end gap-1 text-xs font-semibold">
              <QrCodeIcon className="size-3.5" /> QR
            </p>
          ) : null}
        </div>
      </div>

      {/* Items */}
      <ul className="flex-1 space-y-2 px-4 py-3">
        {order.items.map((it) => (
          <li key={it.id} className={cn(it.done && "text-muted-foreground line-through opacity-60")}>
            <div className="flex items-baseline gap-3">
              <span className="min-w-[2.5ch] text-2xl font-bold tabular-nums">{it.quantity}×</span>
              <span className="min-w-0 flex-1 text-xl leading-snug font-semibold break-words">{it.name}</span>
              {it.added ? (
                <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">
                  Added
                </span>
              ) : null}
            </div>
            {it.note ? (
              <p className="mt-1 ml-[calc(2.5ch+0.75rem)] rounded-lg bg-amber-100 px-2 py-1 text-base font-semibold text-amber-900">
                {it.note}
              </p>
            ) : null}
          </li>
        ))}
      </ul>

      {order.notes ? (
        <p className="mx-4 mb-3 flex items-start gap-2 rounded-lg bg-amber-100 px-3 py-2 text-base font-semibold text-amber-900">
          <MessageSquareTextIcon className="mt-0.5 size-5 shrink-0" />
          <span className="min-w-0 break-words">{order.notes}</span>
        </p>
      ) : null}

      {/* The one big button */}
      <div className="px-4 pb-4">
        {order.status === "new" ? (
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onMove("cooking")}
              className="flex h-16 flex-1 items-center justify-center gap-2 rounded-2xl bg-primary text-xl font-bold text-primary-foreground active:scale-[0.98]">
              <ChefHatIcon className="size-6" />
              Start
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onMove("ready")}
              aria-label="Ready now"
              className="flex h-16 items-center justify-center gap-1 rounded-2xl bg-success/15 px-4 text-base font-bold text-success active:scale-[0.98]">
              <CheckIcon className="size-5" />
              Ready
            </button>
          </div>
        ) : order.status === "cooking" ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onMove("ready")}
            className="flex h-16 w-full items-center justify-center gap-2 rounded-2xl bg-success text-xl font-bold text-white active:scale-[0.98]">
            <CheckIcon className="size-6" />
            {total > 0 ? t("Ready ({n})", { n: total }) : t("Ready")}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => onMove("new")}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-muted text-base font-semibold text-muted-foreground active:scale-[0.98]">
            <Undo2Icon className="size-5" />
            Not ready yet
          </button>
        )}
      </div>
    </li>
  );
}
