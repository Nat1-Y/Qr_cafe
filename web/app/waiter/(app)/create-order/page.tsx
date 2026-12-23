"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import LoadingSpinner from "@/components/waiter/LoadingSpinner";

import { formatOrderNumber } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { departmentColors, departmentTheme } from "@/lib/ordering/department-colors";

import { useWaiterCreateOrder } from "@/components/waiter/create-order/useWaiterCreateOrder";
import OrderFiltersPanel from "@/components/waiter/create-order/OrderFiltersPanel";
import WaiterHeader from "@/components/waiter/create-order/WaiterHeader";
import WaiterCartSidebar from "@/components/waiter/create-order/WaiterCartSidebar";
import MobileCartDialog from "@/components/waiter/create-order/MobileCartDialog";
import MenuItemCard from "@/components/waiter/create-order/MenuItemCard";
import TablePickerDialog from "@/components/waiter/create-order/TablePickerDialog";
import CheckOrderScreen from "@/components/waiter/create-order/CheckOrderScreen";
import { useWaiterSeesOrders } from "@/components/waiter/useWaiterSeesOrders";

export default function CreateOrderPage() {
  const router = useRouter();
  // Owner switch: off = no My orders button for the waiter.
  const { seesOrders } = useWaiterSeesOrders();
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  // "Check your order": Place order opens it; nothing is sent until the waiter says yes.
  const [checking, setChecking] = useState(false);
  const reopenCartOnBack = useRef(false);
  const {
    loading,
    isAddMode,
    existingOrder,
    filteredItems,
    searchQuery,
    setSearchQuery,
    selectedCategory,
    setSelectedCategory,
    selectedMainCategory,
    setSelectedMainCategory,
    creatingOrder,
    selectedTable,
    setSelectedTable,
    orderItems,
    notes,
    setNotes,
    allTables,
    isMobileSummaryOpen,
    setIsMobileSummaryOpen,
    mappedMainCategories,
    mappedSubCategories,
    isFastingCategory,
    addToOrder,
    removeFromOrder,
    updateQuantity,
    updateItemNote,
    calculateTotal,
    handleSubmitOrder,
    formatCurrency,
    forceTableSelection,
    showAvailability,
    menuColors,
    availabilityByItem,
    stockFilter,
    setStockFilter,
    outOfStockCount,
    getItemMainCategory,
  } = useWaiterCreateOrder();

  // How many of each item are in the order, for the count on each tile.
  const quantityById = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of orderItems) map[String(line.menu_item_id)] = line.quantity;
    return map;
  }, [orderItems]);

  // The picked department's colour, or none for "All". The same colours as
  // the department chips, so the screen matches the chip that was tapped.
  const deptColors = useMemo(
    () => departmentColors((mappedMainCategories ?? []).map((c: { id: string }) => c.id)),
    [mappedMainCategories],
  );
  // With colours turned off by the owner, only the section buttons keep their
  // colours: the screen stays plain and light.
  const themeColor =
    !menuColors || !selectedMainCategory || selectedMainCategory === "all"
      ? null
      : (deptColors[selectedMainCategory] ?? null);

  // Dress the whole screen in that colour. It goes on <html> so pop-ups
  // (cart, check order, tables) get it too, and comes off when the waiter
  // picks "All" or leaves this page.
  useEffect(() => {
    if (!themeColor) return;
    const root = document.documentElement;
    const vars = departmentTheme(themeColor);
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    return () => {
      for (const k of Object.keys(vars)) root.style.removeProperty(k);
    };
  }, [themeColor]);

  if (loading) return <LoadingSpinner text="Loading the menu…" />;

  const tableLabel = isAddMode
    ? existingOrder
      ? `${formatOrderNumber(existingOrder)}${existingOrder?.table_number ? ` · Table ${existingOrder.table_number}` : ""}`
      : "Add to order"
    : selectedTable === "takeaway"
      ? "Takeaway"
      : selectedTable
        ? `Table ${selectedTable}`
        : null;

  // Picking is optional unless the business needs a table. Takeaway counts
  // as a pick. Nothing picked is sent as "No table", never as Takeaway.
  const tableRequirementUnmet = !isAddMode && forceTableSelection && !selectedTable;

  const openTablePicker = () => {
    if (!isAddMode) setTablePickerOpen(true);
  };

  const openCheck = async () => {
    if (orderItems.length === 0) return;
    // On phones the cart is a dialog: close it under the check page, and
    // bring it back if the waiter goes back to fix something.
    reopenCartOnBack.current = isMobileSummaryOpen;
    setIsMobileSummaryOpen(false);
    setChecking(true);
  };

  const backToFix = () => {
    setChecking(false);
    if (reopenCartOnBack.current) setIsMobileSummaryOpen(true);
  };

  const trimmedSearchQuery = searchQuery.trim();
  const hasItems = orderItems.length > 0;

  const cartProps = {
    orderItems,
    tableLabel,
    onOpenTablePicker: openTablePicker,
    creatingOrder,
    onUpdateQuantity: updateQuantity,
    onRemoveFromOrder: removeFromOrder,
    onUpdateItemNote: updateItemNote,
    onSubmitOrder: openCheck,
    calculateTotal,
    formatCurrency,
    tableRequirementUnmet,
    isAddMode,
    notes,
    onNotesChange: setNotes,
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      {/* A soft wash of the picked department's colour over the sky: strong
          at the top, clearing to white lower down. Fades between colours. */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-1 transition-[background-color,opacity] duration-500 ease-out motion-reduce:transition-none"
        style={{
          backgroundColor: themeColor ?? "transparent",
          opacity: themeColor ? 1 : 0,
          backgroundImage:
            "radial-gradient(60rem 28rem at 92% -10%, rgb(255 255 255 / 55%), transparent 70%), linear-gradient(180deg, rgb(255 255 255 / 80%) 0%, rgb(255 255 255 / 90%) 28%, rgb(255 255 255 / 97%) 60%, #ffffff 100%)",
        }}
      />
      <WaiterHeader
        onNavigateToDashboard={() => router.push("/waiter")}
        onNavigateToHistory={seesOrders ? () => router.push("/waiter/order-history") : undefined}
        onNavigateToProfile={() => router.push("/waiter/profile")}
        tableLabel={tableLabel}
        tableNeeded={tableRequirementUnmet && hasItems}
        onOpenTablePicker={openTablePicker}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <div className="flex min-h-0 w-full flex-1 gap-5 overflow-hidden px-3 pt-3 sm:px-5 lg:pb-5">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          <OrderFiltersPanel
            selectedMainCategory={selectedMainCategory}
            onSelectMainCategory={(cat) => {
              setSelectedMainCategory(cat);
              setSelectedCategory("all");
            }}
            mainCategories={mappedMainCategories}
            selectedSubCategory={selectedCategory}
            onSelectSubCategory={setSelectedCategory}
            subCategories={mappedSubCategories}
            showSubCategories={isFastingCategory(selectedMainCategory)}
            showStockFilter={showAvailability && outOfStockCount > 0}
            stockFilterActive={stockFilter === "out"}
            onToggleStockFilter={() => setStockFilter(stockFilter === "out" ? "all" : "out")}
            outOfStockCount={outOfStockCount}
          />

          {filteredItems.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-1 pb-20 text-center">
              <p className="text-base font-medium text-foreground">
                {trimmedSearchQuery ? "Nothing matches that" : "Nothing here"}
              </p>
              <p className="text-sm text-muted-foreground">
                {trimmedSearchQuery ? "Try another word." : "Pick another group above."}
              </p>
            </div>
          ) : (
            <div
              className={cn(
                "-mx-1 grid min-h-0 grid-cols-2 content-start gap-3 overflow-y-auto px-1 pt-1 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4 2xl:grid-cols-5",
                hasItems ? "pb-28 lg:pb-2" : "pb-6 lg:pb-2",
              )}>
              {filteredItems.map((item) => (
                <MenuItemCard
                  key={item.id}
                  item={item}
                  quantity={quantityById[String(item.id)] ?? 0}
                  onAddToCart={addToOrder}
                  color={menuColors ? (themeColor ?? deptColors[getItemMainCategory(item)]) : undefined}
                  plain={!menuColors}
                  availability={showAvailability ? availabilityByItem[String(item.id)] : undefined}
                />
              ))}
            </div>
          )}
        </div>

        <aside className="hidden min-h-0 lg:flex lg:w-[380px] lg:flex-col">
          <WaiterCartSidebar {...cartProps} />
        </aside>
      </div>

      <MobileCartDialog open={isMobileSummaryOpen} onOpenChange={setIsMobileSummaryOpen} {...cartProps} />

      <CheckOrderScreen
        open={checking && hasItems}
        orderItems={orderItems}
        tableLabel={tableLabel}
        isAddMode={isAddMode}
        notes={notes}
        total={calculateTotal()}
        formatCurrency={formatCurrency}
        sending={creatingOrder}
        onConfirm={() => void handleSubmitOrder()}
        onBack={backToFix}
      />

      <TablePickerDialog
        open={tablePickerOpen}
        onOpenChange={setTablePickerOpen}
        allTables={allTables}
        selectedTable={selectedTable}
        onPick={setSelectedTable}
      />
    </div>
  );
}
