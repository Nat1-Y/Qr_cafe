import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { Eye, EyeOff, Hourglass, ReceiptText, Wallet } from "@/components/icons";
import { tones } from '@/lib/tones';

// Hooks
import { useCashierData } from './hooks/useCashierData';
import { useCashierStats } from './hooks/useCashierStats';
import {
  useCashierPrintingContext,
  CASHIER_REFRESH_EVENT,
} from '@/context/CashierPrintingContext';

// Components
import { HeaderBanner } from './components/HeaderBanner';
import { MoneyTile, QuickActions, type MoneyTileData } from './components/TillTiles';
import { PrintFailureBanner } from './components/PrintFailureBanner';
import { QrAssistAlerts } from '@/components/qr/QrOrderBits';
import { DateFilterBar } from './components/DateFilterBar';
import { OrdersForPaymentPanel } from './components/OrdersForPaymentPanel';
import { RecentPaymentsPanel } from './components/RecentPaymentsPanel';
import { useEffect } from 'react';
import { ModalSection } from './components/ModalSection';
import SettleAllPaymentsModal from './modals/SettleAllPaymentsModal';
import { ChargeOrderPanel } from './modals/ConfirmCashPaymentModal';
import { useMediaQuery } from '@/hooks/useMediaQuery';

const CashierDashboard = () => {
  const { user } = useAuth() as any;

  // Printing system — the auto-print engine itself lives in
  // CashierPrintingProvider (mounted in DashboardLayout) so it keeps receiving
  // and printing orders even while the cashier is on another page. Here we just
  // consume that single shared instance.
  const {
    qzStatus,
    testQzPrint,
    printOrderImmediately,
    pollUnprintedOrders,
    stuckPrintOrders,
    retryStuckPrint,
  } = useCashierPrintingContext();

  // Data fetching
  const {
    loading,
    dashboardData,
    syncStatus,
    expandedRecentPaymentIds,
    loadingRecentPaymentOrderIds,
    processingOrders,
    isBlockingPaymentUi,
    showReportsModal,
    setShowReportsModal,
    showProfileModal,
    setShowProfileModal,
    showConfirmProcessPaymentModal,
    setShowConfirmProcessPaymentModal,
    confirmProcessPaymentOrder,
    paymentMethod,
    setPaymentMethod,
    profileData,
    setProfileData,
    menuItems,
    menuMainCategoryById,
    orderDetailsById,
    orderIndex,
    handleManualSync,
    refreshDashboardData,
    openProcessPaymentConfirm,
    toggleRecentPaymentDetails,
    updateProfile,
    confirmCashPayment,
    settlingBatch,
    batchProgress,
    showSettleTableModal,
    setShowSettleTableModal,
    handleSettleOrders,
  } = useCashierData({
    user,
    printOrderImmediately,
    pollUnprintedOrders
  });
  // The background print engine (in CashierPrintingProvider) dispatches this
  // event after each print pass. While the dashboard is open, refresh its lists
  // so a newly arrived/printed order shows up without waiting for a poll.
  useEffect(() => {
    const onRefresh = () => {
      refreshDashboardData();
    };
    window.addEventListener(CASHIER_REFRESH_EVENT, onRefresh);
    return () => {
      window.removeEventListener(CASHIER_REFRESH_EVENT, onRefresh);
    };
  }, [refreshDashboardData]);

  // Whether the stat card values (payments count, revenue, pending total) are
  // shown or masked. Persisted so the cashier's privacy preference sticks
  // across reloads/shift changes on the same machine.
  const [showStatsValues, setShowStatsValues] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cashier_dashboard_stats_visible') !== 'false';
    } catch {
      return true;
    }
  });

  const toggleStatsVisibility = () => {
    setShowStatsValues((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('cashier_dashboard_stats_visible', String(next));
      } catch {
        // ignore storage errors (e.g. private mode)
      }
      return next;
    });
  };

  // Stats calculations
  const {
    statsRange,
    setStatsRange,
    customStatsDate,
    setCustomStatsDate,
    businessUnit,
    selectedMenuItemId,
    tableNumberFilter,
    setTableNumberFilter,
    formatCurrency,
    getItemSubtotalBirr,
    getOrderUnitBreakdown,
    getOrderSubtotalForUnitAndMenuItem,
    orderMatchesBusinessUnit,
    getPaymentAmountForSelection,
    statsRangeLabel,
    filteredRecentPayments,
    pendingOrdersTotalBirr,
    todayStats
  } = useCashierStats({
    paymentsAll: dashboardData.paymentsAll,
    ordersForPayment: dashboardData.ordersForPayment,
    user,
    menuItems,
    menuMainCategoryById,
    orderDetailsById
  });

  // Sort orders for payment
  const ordersForPaymentSorted = useMemo(() => {
    const list = Array.isArray(dashboardData.ordersForPayment) ? dashboardData.ordersForPayment : [];
    return list
      .slice()
      .sort((a: any, b: any) => {
        const ad = new Date(a?.created_at || a?.updated_at);
        const bd = new Date(b?.created_at || b?.updated_at);
        const at = Number.isNaN(ad.getTime()) ? null : ad.getTime();
        const bt = Number.isNaN(bd.getTime()) ? null : bd.getTime();
        if (at != null && bt != null) return bt - at;
        if (at != null) return -1;
        if (bt != null) return 1;
        return (b?.id || 0) - (a?.id || 0);
      });
  }, [dashboardData.ordersForPayment]);

  // Filter orders for payment by business unit and table
  const visibleOrders = ordersForPaymentSorted.filter((o: any) => {
    const matchesUnit = orderMatchesBusinessUnit(o);
    const filter = tableNumberFilter.trim().toLowerCase();
    const matchesTable = !filter ||
      String(o.table_number ?? '').trim().toLowerCase() === filter;
    return matchesUnit && matchesTable;
  });

  // Distinct table numbers across the (business-unit-filtered) queue, each with
  // its order count + total, for the table-selector pill row. Table selection
  // itself reuses `tableNumberFilter` (exact match) rather than a new filter.
  const tableSummaries = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    for (const o of ordersForPaymentSorted) {
      if (!orderMatchesBusinessUnit(o)) continue;
      const t = o?.table_number != null ? String(o.table_number).trim() : '';
      if (!t) continue;
      const entry = map.get(t) ?? { count: 0, total: 0 };
      entry.count += 1;
      entry.total += parseFloat(o.total_amount) || 0;
      map.set(t, entry);
    }
    return Array.from(map.entries())
      .sort((a, b) => {
        const an = parseFloat(a[0]);
        const bn = parseFloat(b[0]);
        if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
        return a[0].localeCompare(b[0]);
      })
      .map(([table_number, v]) => ({ table_number, ...v }));
  }, [ordersForPaymentSorted, orderMatchesBusinessUnit]);

  // Drop a stale table filter once that table has no orders left (e.g. all settled).
  useEffect(() => {
    if (!tableNumberFilter) return;
    const filter = tableNumberFilter.trim().toLowerCase();
    const stillExists = ordersForPaymentSorted.some(
      (o: any) => String(o.table_number ?? '').trim().toLowerCase() === filter,
    );
    if (!stillExists) setTableNumberFilter('');
  }, [ordersForPaymentSorted, tableNumberFilter, setTableNumberFilter]);

  const visibleOrdersTotal = visibleOrders.reduce(
    (sum: number, o: any) => sum + (parseFloat(o.total_amount) || 0),
    0,
  );

  const openSettleTableConfirm = () => {
    if (visibleOrders.length === 0 || settlingBatch) return;
    setShowSettleTableModal(true);
  };

  const confirmSettleTable = () => handleSettleOrders(visibleOrders, paymentMethod);


  // Stats cards data
  const HIDDEN_STATS_PLACEHOLDER = '••••••';
  // "Today's" -> "Today", "This Week's" -> "This week"
  const rangeText = statsRangeLabel.replace(/'s$/i, '').toLowerCase();
  const rangeHint = rangeText.charAt(0).toUpperCase() + rangeText.slice(1);
  const statsCards: MoneyTileData[] = [
    {
      label: 'Waiting to be paid',
      hint: 'Right now',
      value: showStatsValues ? formatCurrency(pendingOrdersTotalBirr || 0) : HIDDEN_STATS_PLACEHOLDER,
      icon: Hourglass,
      tone: tones.peach,
    },
    {
      label: 'Money in',
      hint: rangeHint,
      value: showStatsValues ? formatCurrency(todayStats.totalRevenue) : HIDDEN_STATS_PLACEHOLDER,
      icon: Wallet,
      tone: tones.mint,
    },
    {
      label: 'Payments taken',
      hint: rangeHint,
      value: showStatsValues ? todayStats.paymentsProcessed : HIDDEN_STATS_PLACEHOLDER,
      icon: ReceiptText,
      tone: tones.sky,
    },
  ];

  // Wide screens dock the charge panel beside the queue instead of a dialog.
  const isWide = useMediaQuery('(min-width: 1024px)');
  const showDockedCharge = isWide && showConfirmProcessPaymentModal && !!confirmProcessPaymentOrder;

  if (loading) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-8 p-4 md:p-8 lg:p-10">
        <Skeleton className="h-24 w-80" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            {[1, 2, 3].map(i => (
              <Skeleton key={i} className="h-[164px] w-full rounded-card" />
            ))}
          </div>
          <Skeleton className="h-[164px] w-full rounded-card" />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Skeleton className="h-96 w-full rounded-card" />
          <Skeleton className="h-72 w-full rounded-card" />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-8 p-4 md:p-8 lg:p-10">
      {/* Blocks the till while a payment is being recorded */}
      {isBlockingPaymentUi && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 flex items-center justify-center bg-overlay" style={{ zIndex: 2147483647 }}>
          <div className="mx-4 flex w-full max-w-xs flex-col items-center gap-4 rounded-card bg-card p-6 shadow-pop">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-muted border-t-primary" />
            <p className="text-sm font-medium text-foreground">Saving payment…</p>
          </div>
        </div>,
        document.body
      )}

      <HeaderBanner
        userName={user?.full_name || user?.name || user?.username}
        qzStatus={qzStatus}
        syncStatus={syncStatus}
        waitingCount={visibleOrders.length}
        actions={
          <>
            <DateFilterBar
              statsRange={statsRange}
              setStatsRange={setStatsRange}
              customStatsDate={customStatsDate}
              setCustomStatsDate={setCustomStatsDate}
            />
            <button
              type="button"
              onClick={toggleStatsVisibility}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-card px-4 text-sm font-semibold text-muted-foreground shadow-soft transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
              aria-label={showStatsValues ? 'Hide numbers' : 'Show numbers'}
              title={showStatsValues ? 'Hide numbers' : 'Show numbers'}
            >
              {showStatsValues ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              <span>{showStatsValues ? 'Hide numbers' : 'Show numbers'}</span>
            </button>
          </>
        }
      />

      {/* Persistent alert for orders stuck failing to print */}
      <PrintFailureBanner
        stuckOrders={stuckPrintOrders}
        onRetry={retryStuckPrint}
      />

      {/* Guest requests from QR tables ("Call waiter", "Ask for the bill") */}
      <QrAssistAlerts />

      {/* Money at a glance (bold tiles) and everyday shortcuts */}
      <section aria-label="At a glance" className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          {statsCards.map((card) => (
            <MoneyTile key={card.label} {...card} />
          ))}
        </div>
        <QuickActions syncStatus={syncStatus} onManualSync={handleManualSync} onTestPrint={testQzPrint} />
      </section>

      {/* Live orders (60%) and the current order / payment (40%) */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <OrdersForPaymentPanel
          orders={visibleOrders}
          loading={loading}
          expandedPaymentIds={expandedRecentPaymentIds}
          loadingOrderIds={loadingRecentPaymentOrderIds}
          processingOrderIds={processingOrders}
          isBlockingPaymentUi={isBlockingPaymentUi}
          businessUnit={businessUnit}
          selectedMenuItemId={selectedMenuItemId}
          tableNumberFilter={tableNumberFilter}
          setTableNumberFilter={setTableNumberFilter}
          tableSummaries={tableSummaries}
          visibleOrdersTotal={visibleOrdersTotal}
          onOpenSettleTable={openSettleTableConfirm}
          settlingBatch={settlingBatch}
          formatCurrency={formatCurrency}
          getOrderSubtotalForUnitAndMenuItem={getOrderSubtotalForUnitAndMenuItem}
          getOrderUnitBreakdown={getOrderUnitBreakdown}
          getItemSubtotalBirr={getItemSubtotalBirr}
          toggleRecentPaymentDetails={toggleRecentPaymentDetails}
          onConfirmPayment={openProcessPaymentConfirm}
          currentUserId={user?.id}
          currentUserRole={user?.role}
          selectedOrderId={showDockedCharge ? confirmProcessPaymentOrder?.id : null}
        />

        <div className="space-y-6 lg:sticky lg:top-6">
          {isWide && (
            showDockedCharge ? (
              <ChargeOrderPanel
                confirmProcessPaymentOrder={confirmProcessPaymentOrder}
                isBlockingPaymentUi={isBlockingPaymentUi}
                isProcessing={processingOrders.has(confirmProcessPaymentOrder?.id)}
                paymentMethod={paymentMethod}
                setPaymentMethod={setPaymentMethod}
                onConfirm={() => confirmCashPayment(confirmProcessPaymentOrder, paymentMethod)}
                onCancel={() => setShowConfirmProcessPaymentModal(false)}
                formatCurrency={formatCurrency}
                getOrderUnitBreakdown={getOrderUnitBreakdown}
                getItemSubtotalBirr={getItemSubtotalBirr}
              />
            ) : (
              <div className="flex items-center gap-4 rounded-card bg-card/70 p-6 shadow-soft">
                <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${tones.sky.tile} ${tones.sky.ink}`}>
                  <Wallet className="size-6" />
                </span>
                <div>
                  <p className="font-semibold text-foreground">Current order</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">Pick an order on the left to confirm it.</p>
                </div>
              </div>
            )
          )}

          <RecentPaymentsPanel
            payments={filteredRecentPayments}
            loading={loading}
            expandedPaymentIds={expandedRecentPaymentIds}
            loadingOrderIds={loadingRecentPaymentOrderIds}
            orderDetailsById={orderDetailsById}
            orderIndex={orderIndex}
            businessUnit={businessUnit}
            selectedMenuItemId={selectedMenuItemId}
            formatCurrency={formatCurrency}
            getOrderUnitBreakdown={getOrderUnitBreakdown}
            getItemSubtotalBirr={getItemSubtotalBirr}
            getPaymentAmountForSelection={getPaymentAmountForSelection}
            toggleRecentPaymentDetails={toggleRecentPaymentDetails}
          />
        </div>
      </div>

      {/* Modals — the charge dialog only opens on narrow screens; wide screens use the docked panel */}
      <ModalSection
        isOnline={syncStatus.online}
        user={user}
        paymentMethod={paymentMethod}
        setPaymentMethod={setPaymentMethod}
        showConfirmProcessPaymentModal={showConfirmProcessPaymentModal && !isWide}
        setShowConfirmProcessPaymentModal={setShowConfirmProcessPaymentModal}
        confirmProcessPaymentOrder={confirmProcessPaymentOrder}
        isBlockingPaymentUi={isBlockingPaymentUi}
        isProcessing={processingOrders.has(confirmProcessPaymentOrder?.id)}
        onConfirmCashPayment={() => confirmCashPayment(confirmProcessPaymentOrder, paymentMethod)}
        showReportsModal={showReportsModal}
        setShowReportsModal={setShowReportsModal}
        todayStats={todayStats}
        showProfileModal={showProfileModal}
        setShowProfileModal={setShowProfileModal}
        profileData={profileData}
        setProfileData={setProfileData}
        onUpdateProfile={updateProfile}
        formatCurrency={formatCurrency}
        getOrderUnitBreakdown={getOrderUnitBreakdown}
        getItemSubtotalBirr={getItemSubtotalBirr}
      />

      <SettleAllPaymentsModal
        open={showSettleTableModal}
        onOpenChange={(open) => { if (!open && !settlingBatch) setShowSettleTableModal(false); }}
        count={visibleOrders.length}
        total={visibleOrdersTotal}
        employeeName={tableNumberFilter ? `Table ${tableNumberFilter}` : undefined}
        isProcessing={settlingBatch}
        progress={batchProgress}
        paymentMethod={paymentMethod}
        setPaymentMethod={setPaymentMethod}
        onConfirm={confirmSettleTable}
        formatCurrency={formatCurrency}
      />
    </div>
  );
};

export default CashierDashboard;
