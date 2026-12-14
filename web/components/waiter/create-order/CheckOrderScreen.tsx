/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { t } from "@/lib/i18n";
import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, CheckIcon, Loader2, MapPin } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { splitItemSize } from "@/lib/ordering/item-size";

/** Add our history entry (for the phone's Back button) and remember it. */
function pushEntry(marker: { current: number | null }) {
  marker.current = Date.now();
  window.history.pushState({ ...((window.history.state as object | null) ?? {}), waiterCheck: marker.current }, "");
}

/** Is our history entry the one the browser is on? */
function isCurrentEntry(marker: { current: number | null }): boolean {
  return marker.current != null && (window.history.state as { waiterCheck?: number } | null)?.waiterCheck === marker.current;
}

interface CheckOrderScreenProps {
  open: boolean;
  orderItems: any[];
  /** "Table 4", "Takeaway", "#12 · Table 4" (adding to an order)… */
  tableLabel: string | null;
  isAddMode: boolean;
  /** Note for the whole order. */
  notes: string;
  total: string;
  formatCurrency: (val: any) => string;
  sending: boolean;
  /** "Yes, send order". */
  onConfirm: () => void;
  /** "Go back and fix": close, keeping the cart as it is. */
  onBack: () => void;
}

/**
 * The last look before an order goes to the kitchen. Waiters sometimes sent
 * the wrong amount (1 kg when the guest wanted ½ kg), so "Send" opens this
 * full-screen page first: every item in big, bold type — the size or amount
 * biggest of all — how many, any notes, the table and the total. Nothing else
 * on screen; two big buttons: send, or go back and fix.
 */
export function CheckOrderScreen({
  open,
  orderItems,
  tableLabel,
  isAddMode,
  notes,
  total,
  formatCurrency,
  sending,
  onConfirm,
  onBack,
}: CheckOrderScreenProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const backRef = useRef(onBack);
  const sendingRef = useRef(sending);
  useEffect(() => {
    backRef.current = onBack;
    sendingRef.current = sending;
  }, [onBack, sending]);

  // The phone's Back button closes this page ("go back and fix") instead of
  // leaving the order screen: while open, one history entry of ours sits on
  // top. `marker` is that entry; `confirming` is our own step back off it
  // just before sending, so the app's move to the next screen comes last.
  const marker = useRef<number | null>(null);
  const confirming = useRef(false);

  // While open: no page scrolling behind it, start reading at the top, and
  // Escape or the phone's Back button means "go back and fix".
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    titleRef.current?.focus();
    pushEntry(marker);

    const onPop = () => {
      if (confirming.current) return;
      marker.current = null;
      // Mid-send, stay put (and keep Back working); otherwise go back and fix.
      if (sendingRef.current) pushEntry(marker);
      else backRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !sendingRef.current) {
        e.preventDefault();
        backRef.current();
      }
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      // Closed with "Go back and fix": drop the history entry we added.
      if (isCurrentEntry(marker)) window.history.back();
      marker.current = null;
    };
  }, [open]);

  // Sending failed and the page is still open: put Back's entry back.
  const wasSending = useRef(false);
  useEffect(() => {
    if (open && wasSending.current && !sending && marker.current == null) pushEntry(marker);
    wasSending.current = sending;
  }, [open, sending]);

  /** Step off our history entry first, then send — so nothing undoes the app's next screen. */
  const confirm = () => {
    if (sendingRef.current || confirming.current) return;
    if (!isCurrentEntry(marker)) {
      onConfirm();
      return;
    }
    confirming.current = true;
    const afterBack = () => {
      window.removeEventListener("popstate", afterBack);
      marker.current = null;
      confirming.current = false;
      onConfirm();
    };
    window.addEventListener("popstate", afterBack);
    window.history.back();
  };

  if (!open || typeof document === "undefined") return null;

  const totalCount = orderItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="check-order-title"
      className="fixed inset-0 z-[60] flex flex-col bg-background text-foreground">
      {/* Where it goes */}
      <header
        className="shrink-0 border-b border-border bg-card px-4 pb-4"
        style={{ paddingTop: "max(16px, env(safe-area-inset-top))" }}>
        <div className="mx-auto max-w-2xl">
          <h1
            id="check-order-title"
            ref={titleRef}
            tabIndex={-1}
            className="text-[26px] leading-tight font-bold tracking-tight outline-none sm:text-3xl">
            Check your order
          </h1>
          <p className="mt-1 text-base text-muted-foreground sm:text-lg">
            Is this exactly what the guest asked for?
          </p>
          <p className="mt-3 inline-flex max-w-full items-center gap-2 rounded-full bg-highlight px-4 py-2 text-xl font-bold text-highlight-foreground">
            <MapPin className="size-6 shrink-0" aria-hidden />
            <span className="truncate">
              {isAddMode ? `Adding to ${tableLabel ?? "the order"}` : (tableLabel ?? "No table")}
            </span>
          </p>
        </div>
      </header>

      {/* What it is */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        <ul className="mx-auto max-w-2xl space-y-3" aria-label="Items in this order">
          {orderItems.map((item) => {
            const { name, size } = splitItemSize(String(item.menu_item_name ?? ""));
            const note = String(item.note ?? "").trim();
            return (
              <li key={item.menu_item_id} className="rounded-2xl bg-card p-4 shadow-soft">
                <p className="text-2xl leading-tight font-bold [overflow-wrap:anywhere]">{name}</p>
                <div className="mt-3 flex flex-wrap items-stretch gap-3">
                  {size ? (
                    <div className="min-w-[9rem] flex-1 rounded-xl bg-primary px-4 py-2.5 text-primary-foreground">
                      <span className="block text-base font-semibold tracking-wide uppercase opacity-90">Size</span>
                      <span className="block text-[2.5rem] leading-tight font-extrabold [overflow-wrap:anywhere]">{size}</span>
                    </div>
                  ) : null}
                  <div className="min-w-[7.5rem] rounded-xl bg-muted px-4 py-2.5">
                    <span className="block text-base font-semibold tracking-wide text-muted-foreground uppercase">How many</span>
                    <span className="block text-[2.25rem] leading-tight font-extrabold tabular-nums">{item.quantity}</span>
                  </div>
                </div>
                {note ? (
                  <p className="mt-3 rounded-xl bg-warning-soft px-4 py-2.5 text-lg font-semibold text-warning [overflow-wrap:anywhere]">{t("Note: {note}", { note })}</p>
                ) : null}
              </li>
            );
          })}
        </ul>

        {notes.trim() ? (
          <div className="mx-auto mt-3 max-w-2xl rounded-2xl bg-warning-soft p-4 text-warning">
            <p className="text-base font-semibold tracking-wide uppercase">Note for the whole order</p>
            <p className="mt-1 text-lg font-semibold [overflow-wrap:anywhere]">{notes.trim()}</p>
          </div>
        ) : null}
      </main>

      {/* Total and the two choices */}
      <footer
        className="shrink-0 border-t border-border bg-card px-4 pt-3"
        style={{ paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}>
        <div className="mx-auto max-w-2xl space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-lg font-semibold">
              Total <span className="font-normal text-muted-foreground">· {totalCount} {totalCount === 1 ? "item" : "items"}</span>
            </span>
            <span className="text-3xl font-extrabold tabular-nums">{formatCurrency(total)}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Button
              size="charge"
              className="h-16 w-full text-lg sm:order-2"
              disabled={sending}
              aria-busy={sending}
              onClick={confirm}>
              {sending ? <Loader2 className="size-6 animate-spin" /> : <CheckIcon className="size-6" />}
              {sending ? "Sending…" : "Yes, send order"}
            </Button>
            <Button
              size="charge"
              variant="outline"
              className="h-16 w-full text-lg sm:order-1"
              disabled={sending}
              onClick={onBack}>
              <ArrowLeft className="size-6" />
              Go back and fix
            </Button>
          </div>
        </div>
      </footer>
    </div>,
    document.body,
  );
}

export default CheckOrderScreen;
