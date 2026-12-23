"use client";
import { LanguageSwitch } from "@/components/language-switch";
import { t } from "@/lib/i18n";
/* eslint-disable @typescript-eslint/no-explicit-any */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, PackageIcon, SearchIcon, X } from "@/components/icons";
import { useWaiterAuth } from "@/components/waiter/auth-context";
import { clearDeviceEnrollment, forgetMyWaiter, getMyWaiter, isDeviceEnrolled } from "@/lib/waiter/device";
import { InstallApp } from "@/components/install-app";
import { waiterServices } from "@/lib/waiter/api";
import Logo from "@/components/layout/logo";
import { PoweredByNyt } from "@/components/brand/nyt-promo";
import { PinDots, PinKeypad } from "@/components/pin-keypad";
import { StatusBadge } from "@/components/status-badge";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { friendlyError } from "@/lib/errors";

type Waiter = {
  id: string;
  username?: string;
  full_name?: string;
  name?: string;
};

type WaiterVisibleItem = {
  id: string;
  name: string;
  unit: string;
  base_unit: string;
  min_quantity: number;
  quantity: number;
};

const PIN_LENGTH = 4;

// Show the "find your name" box only when the list is long.
const SEARCH_FROM = 9;

// Soft, light tints so each waiter's circle looks a little different.
const TINTS = [
  "bg-highlight text-highlight-foreground",
  "bg-success-soft text-success",
  "bg-warning-soft text-warning",
  "bg-info-soft text-info",
  "bg-brand-soft text-primary",
];

const nameOf = (w: Waiter | null) => (w ? w.full_name || w.name || w.username || "" : "");

function getInitials(name: string): string {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = (w: string) => Array.from(w)[0] ?? "";
  if (parts.length === 0) return "?";
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join("").toUpperCase();
  return (first(parts[0]) + first(parts[parts.length - 1])).toUpperCase();
}

function Avatar({ name, tint, className }: { name: string; tint: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight", tint, className)}>
      {getInitials(name)}
    </span>
  );
}

function StockDialog({ items }: { items: WaiterVisibleItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-card/80 px-4 text-sm font-medium text-foreground shadow-soft transition-colors hover:bg-card">
        <PackageIcon className="size-4 text-primary" />
        Stock
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-md overflow-hidden p-0">
          <DialogTitle className="px-6 pt-6 text-section">Stock right now</DialogTitle>
          <ul className="max-h-[65vh] divide-y divide-border overflow-y-auto px-6 pb-4">
            {items.map((item) => {
              const out = item.quantity <= 0;
              const low = !out && item.min_quantity > 0 && item.quantity <= item.min_quantity;
              return (
                <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{item.name}</p>
                    <p className="text-meta text-muted-foreground">{t("{quantity} {value} left", { quantity: item.quantity, value: item.base_unit || item.unit || "" })}</p>
                  </div>
                  {out ? (
                    <StatusBadge kind="stock" status="out" />
                  ) : low ? (
                    <StatusBadge kind="stock" status="low" />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function WaiterLoginPage() {
  const router = useRouter();
  const { login, isAuthenticated, loading: authLoading } = useWaiterAuth();

  const [waiters, setWaiters] = useState<Waiter[]>([]);
  const [loadingWaiters, setLoadingWaiters] = useState(true);
  // The names couldn't be loaded (no internet, or the system is restarting).
  const [cantReach, setCantReach] = useState(false);
  const [query, setQuery] = useState("");

  const [selected, setSelected] = useState<Waiter | null>(null);
  const [pin, setPin] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [shake, setShake] = useState(false);
  const submittingRef = useRef(false);

  // Owner-chosen stock items, shown behind a small "Stock" button.
  const [visibleItems, setVisibleItems] = useState<WaiterVisibleItem[]>([]);

  // Device must be enrolled before anyone can sign in.
  useEffect(() => {
    if (authLoading) return;
    if (!isDeviceEnrolled()) {
      router.replace("/waiter/enroll");
      return;
    }
    if (isAuthenticated) {
      router.replace("/waiter/create-order");
      return;
    }
    // This waiter's own phone (set up with their sign-in QR): open on their PIN.
    const me = getMyWaiter();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (me) setSelected((cur) => cur ?? { id: me.id, full_name: me.name });
  }, [authLoading, isAuthenticated, router]);

  // Keeps trying until the names arrive. A failed try is never shown as
  // "no waiters yet": that sent every waiter to the manager for nothing.
  useEffect(() => {
    if (authLoading || !isDeviceEnrolled()) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      clearTimeout(timer);
      try {
        const res: any = await waiterServices.users.getWaiters();
        const list: Waiter[] = res?.data?.data?.users ?? res?.data?.users ?? [];
        if (active) {
          const names = (Array.isArray(list) ? list : [])
            .filter((u) => nameOf(u).trim())
            .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
          setWaiters(names);
          // The phone's waiter was turned off or removed: back to the name list.
          const me = getMyWaiter();
          if (me && !names.some((w) => w.id === me.id)) {
            forgetMyWaiter();
            setSelected((cur) => (cur?.id === me.id ? null : cur));
          }
          setCantReach(false);
          setLoadingWaiters(false);
        }
      } catch (err: any) {
        if (!active) return;
        if (err?.response?.status === 401) {
          // The owner removed this phone from the Devices page.
          clearDeviceEnrollment();
          router.replace("/waiter/enroll");
          return;
        }
        setCantReach(true);
        timer = setTimeout(load, 4000);
      }
    };
    void load();
    window.addEventListener("online", load);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("online", load);
    };
  }, [authLoading, router]);

  useEffect(() => {
    let active = true;
    waiterServices.inventory.getWaiterVisibleItems().then((items) => {
      if (active) setVisibleItems(items);
    });
    return () => {
      active = false;
    };
  }, []);

  // Tint by place in the full list, so a waiter keeps the same colour while searching.
  const tintOf = useMemo(() => {
    const map = new Map<string, string>();
    waiters.forEach((w, i) => map.set(w.id, TINTS[i % TINTS.length]));
    return (id: string) => map.get(id) ?? TINTS[0];
  }, [waiters]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return waiters;
    return waiters.filter((w) =>
      [w.full_name, w.name, w.username].some((v) => String(v || "").toLowerCase().includes(q)),
    );
  }, [waiters, query]);

  const selectedName = nameOf(selected);

  const submit = useCallback(
    async (enteredPin: string) => {
      if (!selected || submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      try {
        const u = await login(selectedName.trim(), enteredPin);
        // Another waiter used this phone: stop opening on the first one's PIN.
        const me = getMyWaiter();
        if (me && me.id !== u.id) forgetMyWaiter();
        router.replace("/waiter/create-order");
      } catch (err: any) {
        setError(friendlyError(err, "Wrong PIN. Try again."));
        setShake(true);
        setTimeout(() => {
          setShake(false);
          setPin("");
        }, 450);
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [selected, selectedName, login, router],
  );

  const pressDigit = useCallback(
    (digit: string) => {
      if (submittingRef.current) return;
      setError("");
      setPin((prev) => {
        if (prev.length >= PIN_LENGTH) return prev;
        const next = prev + digit;
        // Sign in the moment the last number is typed.
        if (next.length === PIN_LENGTH) setTimeout(() => submit(next), 60);
        return next;
      });
    },
    [submit],
  );

  const backspace = useCallback(() => {
    setError("");
    setPin((p) => p.slice(0, -1));
  }, []);

  const choose = useCallback((w: Waiter) => {
    setSelected(w);
    setPin("");
    setError("");
  }, []);

  const goBack = useCallback(() => {
    setSelected(null);
    setPin("");
    setError("");
  }, []);

  // Keyboard support on the PIN screen.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= "0" && e.key <= "9") pressDigit(e.key);
      else if (e.key === "Backspace") backspace();
      else if (e.key === "Escape") goBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, pressDigit, backspace, goBack]);

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 pt-10 pb-5 sm:pt-14">
      <LanguageSwitch className="fixed top-4 right-4 z-40" />
      <style>{`
        @keyframes wp-shake {
          0%, 100% { transform: translateX(0); }
          20%, 60% { transform: translateX(-8px); }
          40%, 80% { transform: translateX(8px); }
        }
        .wp-shake { animation: wp-shake 0.4s ease-in-out; }
      `}</style>

      {/* The business's logo, big, with a slow breath of light behind it. */}
      <span className="breath shrink-0 rounded-full">
        <Logo className={cn("transition-[width,height] duration-500", selected ? "size-24 sm:size-28" : "size-32 sm:size-36")} />
      </span>

      <main className="flex w-full flex-1 flex-col items-center pt-10 sm:pt-12">
        {!selected ? (
          <div key="list" className="w-full max-w-3xl animate-rise motion-reduce:animate-none">
            {waiters.length >= SEARCH_FROM ? (
              <div className="relative mx-auto mb-6 max-w-sm">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-5 size-5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Find your name"
                  aria-label="Find your name"
                  className="h-14 w-full rounded-full bg-card/90 pr-12 pl-13 text-base text-foreground shadow-soft outline-none placeholder:text-muted-foreground focus-visible:ring-4 focus-visible:ring-ring"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear"
                    className="absolute top-1/2 right-2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted">
                    <X className="size-4" />
                  </button>
                ) : null}
              </div>
            ) : null}

            {loadingWaiters ? (
              <div className="flex flex-col items-center gap-4 py-16 text-center text-muted-foreground">
                <Loader2 className="size-7 animate-spin" />
                {cantReach ? (
                  <p role="status" className="text-base">
                    Can&apos;t connect right now. Trying again by itself…
                  </p>
                ) : null}
              </div>
            ) : waiters.length === 0 ? (
              <p className="py-16 text-center text-base text-muted-foreground">
                No waiters yet. Ask your manager to add you.
              </p>
            ) : shown.length === 0 ? (
              <p className="py-16 text-center text-base text-muted-foreground">No name like that.</p>
            ) : (
              <ul className="flex flex-wrap justify-center gap-3 sm:gap-4">
                {shown.map((w, i) => {
                  const label = nameOf(w);
                  return (
                    <li
                      key={w.id}
                      className="w-[calc(50%-0.375rem)] animate-rise sm:w-44 motion-reduce:animate-none"
                      style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}>
                      <button
                        type="button"
                        onClick={() => choose(w)}
                        className="flex h-full min-h-[148px] w-full flex-col items-center justify-center gap-3 rounded-[1.75rem] bg-card/90 px-3 py-5 text-center shadow-soft transition-[background-color,transform] duration-150 outline-none [touch-action:manipulation] hover:bg-card active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-ring motion-reduce:active:scale-100">
                        <Avatar name={label} tint={tintOf(w.id)} className="size-16 text-xl" />
                        <span className="line-clamp-2 text-base leading-snug font-medium text-foreground [overflow-wrap:anywhere]">
                          {label}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : (
          <div key="pin" className="flex w-full max-w-sm animate-rise flex-col items-center motion-reduce:animate-none">
            <div className="relative flex w-full items-center justify-center">
              <button
                type="button"
                onClick={goBack}
                disabled={submitting}
                aria-label="Back to names"
                className="absolute left-0 flex size-12 items-center justify-center rounded-full bg-card/80 text-muted-foreground shadow-soft transition-colors hover:text-foreground disabled:opacity-50">
                <ArrowLeft className="size-5" />
              </button>
              <div className="flex min-w-0 flex-col items-center gap-2 px-14">
                <Avatar name={selectedName} tint={tintOf(selected.id)} className="size-16 text-xl" />
                <p className="max-w-full truncate text-xl font-medium text-foreground">{selectedName}</p>
              </div>
            </div>

            <div className={cn("mt-7 flex h-10 flex-col items-center", shake && "wp-shake")}>
              {submitting ? (
                <Loader2 className="size-5 animate-spin text-primary" />
              ) : (
                <PinDots length={PIN_LENGTH} filled={pin.length} error={Boolean(error)} />
              )}
            </div>
            <p role="alert" className="h-5 text-center text-sm text-destructive">
              {error}
            </p>

            <div className="mt-6">
              <PinKeypad onDigit={pressDigit} onBackspace={backspace} disabled={submitting} />
            </div>
          </div>
        )}
      </main>

      <footer className="mt-10 flex w-full max-w-3xl flex-col items-center gap-4">
        {/* Opened in the browser, not from the app icon: offer to install it. */}
        <InstallApp />
        {visibleItems.length > 0 && !selected ? <StockDialog items={visibleItems} /> : null}
        <PoweredByNyt placement="business-sign-in" className="text-[11px] opacity-70" />
      </footer>
    </div>
  );
}
