"use client";

import { LanguageSwitch } from "@/components/language-switch";
import { t } from "@/lib/i18n";
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { BanknoteIcon, ListIcon, LogOutIcon, PlusIcon, ScanLineIcon, ShieldCheckIcon } from "@/components/icons";

import { BackButton } from "@/components/waiter/BackButton";
import BranchBadge from "@/components/waiter/BranchBadge";
import { useWaiterAuth } from "@/components/waiter/auth-context";
import { useWaiterData } from "@/components/waiter/dashboard/useWaiterData";
import { useWaiterStats } from "@/components/waiter/dashboard/useWaiterStats";
import { todayIso } from "@/components/date-filter-bar";
import { formatETB } from "@/lib/format";
import { QrTableOrders } from "@/components/waiter/dashboard/QrTableOrders";
import { getDeviceToken } from "@/lib/waiter/device";
import { getWaiterToken } from "@/lib/waiter/auth";
import { waiterServices } from "@/lib/waiter/api";
import { NotificationBell } from "@/components/notify/notification-bell";
import { WalletCard } from "@/components/waiter/dashboard/WalletCard";
import { useWaiterSeesOrders } from "@/components/waiter/useWaiterSeesOrders";
import { useWaiterReceipts } from "@/components/waiter/useWaiterReceipts";

/** Waiter home: hello, one big New order button, QR tables, and a link to my orders.
 *  When the owner turns off "Waiters see their orders and money", only New order
 *  and the QR tables stay. */
export default function WaiterDashboardPage() {
  const { user, logout } = useWaiterAuth();
  const router = useRouter();
  const [today] = useState(() => ({ from: todayIso(), to: todayIso() }));
  // QR table orders + guest requests, scoped to this device's branch.
  const [qrAuth] = useState(() => ({ deviceToken: getDeviceToken(), bearer: getWaiterToken() }));

  const { loading, dashboardData } = useWaiterData(user?.id);
  const { stats } = useWaiterStats(dashboardData.myOrders, today);
  const { ready, seesOrders } = useWaiterSeesOrders();
  const { ready: receiptsReady, receipts } = useWaiterReceipts();
  const [left, setLeft] = useState<number | null>(null);

  // Money left to send to the owner, only when the owner uses waiter receipts.
  useEffect(() => {
    if (!receipts) return;
    let live = true;
    const load = () =>
      waiterServices.receipts
        .mine()
        .then((r) => {
          const data = (r.data?.data ?? r.data) as { left?: number } | undefined;
          if (live && typeof data?.left === "number") setLeft(data.left);
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 10_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [receipts]);

  const handleLogout = () => {
    logout();
    router.push("/waiter/login");
  };

  const firstName = String(user?.full_name || "").trim().split(/\s+/)[0];

  if (loading || !ready || !receiptsReady) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-4 md:p-8">
        <BackButton />
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-16 w-full rounded-full" />
        <Skeleton className="h-64 w-full rounded-card" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 md:p-8">
      <BackButton />

      {/* Hello, and sign out (My profile is on the New order screen) */}
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-[26px] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-title">{t("Hello{value}", { value: firstName ? `, ${firstName}` : "" })}</h1>
          <BranchBadge className="mt-1.5" />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <LanguageSwitch />
          <NotificationBell bearer={qrAuth.bearer} app="waiter" />
          <Button
            variant="ghost"
            size="icon-lg"
            className="text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
            onClick={handleLogout}
            aria-label="Sign out"
            title="Sign out">
            <LogOutIcon className="size-5" />
          </Button>
        </div>
      </header>

      {/* The one main job */}
      <Button size="charge" className="h-16 w-full text-lg" onClick={() => router.push("/waiter/create-order")}>
        <PlusIcon className="size-6" />
        New order
      </Button>

      {seesOrders && (
        <>
          {/* Two plain numbers for today */}
          <div className="grid grid-cols-2 gap-3">
            <Figure label="My orders today" value={String(stats.ordersCreated)} />
            {receipts ? (
              <Figure label="Left to send" value={left == null ? "…" : formatETB(left)} />
            ) : (
              <Figure label="Still to pay" value={formatETB(stats.pendingBalance)} />
            )}
          </div>

          {/* Money I get for the items I sell: one line */}
          <WalletCard />
        </>
      )}

      <QrTableOrders auth={qrAuth} waiterId={user?.id ? String(user.id) : null} />

      {receipts && (
        <>
          <Button variant="outline" size="lg" className="w-full" onClick={() => router.push("/waiter/profile")}>
            <BanknoteIcon />
            My bank accounts
          </Button>

          <Button variant="outline" size="lg" className="w-full" onClick={() => router.push("/waiter/verify-receipts")}>
            <ShieldCheckIcon />
            Verify receipts
          </Button>

          <Button variant="outline" size="lg" className="w-full" onClick={() => router.push("/waiter/check-receipts")}>
            <ScanLineIcon />
            Send receipts
          </Button>
        </>
      )}

      {seesOrders && (
        <Button variant="outline" size="lg" className="w-full" onClick={() => router.push("/waiter/order-history")}>
          <ListIcon />
          See all my orders
        </Button>
      )}
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card bg-card px-4 py-3 shadow-soft">
      <p className="text-meta text-muted-foreground">{label}</p>
      <p className="text-xl leading-tight font-semibold text-foreground">{value}</p>
    </div>
  );
}
