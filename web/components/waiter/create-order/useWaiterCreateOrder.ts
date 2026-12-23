"use client";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect, @typescript-eslint/no-unused-vars */

import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { waiterServices as api } from "@/lib/waiter/api";
import { useWaiterAuth } from "@/components/waiter/auth-context";
import { toast } from "@/lib/i18n/toast";
import { ADD_ITEMS_ORDER_SESSION_KEY } from "@/components/waiter/order-history/useWaiterOrderHistory";
import { extractMenuItemsFromResponse, normalizeMenuItems } from "@/lib/ordering/menu";
import { buildWaiterOrderLines, waiterCartTotal } from "@/lib/ordering/cart";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { doneAddingItems, readDraft, saveDraft } from "@/lib/waiter/memory";
import { t } from "@/lib/i18n";
import { sectionKeyOf, sectionsFromItems, waiterSections, type MenuSection } from "@/lib/menu-sections";

/** The smaller group inside a section (Beer, Breakfast…). */
const groupOf = (item: any): string => item.category || item.sub_category || "";

export const useWaiterCreateOrder = () => {
  const { user, logout } = useWaiterAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  // When present, this screen adds items to an already-created order instead
  // of creating a new one. The order id comes from the URL (so the page is
  // linkable/refresh-safe as an id), the order's own data — for read-only
  // context — comes from the sessionStorage handoff written by the
  // order-history page's "Add Items" button. No id match = create-new-order
  // mode, an acceptable non-destructive fallback (e.g. a direct visit to this
  // URL without going through that button).
  const orderIdParam = searchParams?.get("orderId") || null;
  const existingOrder = useMemo(() => {
    if (!orderIdParam) return null;
    try {
      const raw = sessionStorage.getItem(ADD_ITEMS_ORDER_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && String(parsed.id) === String(orderIdParam)
        ? parsed
        : null;
    } catch {
      return null;
    }
  }, [orderIdParam]);
  const isAddMode = !!orderIdParam;
  const [loading, setLoading] = useState(true);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  // The owner's sections, exactly as on the owner's Menu page.
  const [sections, setSections] = useState<MenuSection[]>([]);
  const [filteredItems, setFilteredItems] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedMainCategory, setSelectedMainCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [creatingOrder, setCreatingOrder] = useState(false);
  // An order started before going Home (or to My orders) is still here on the way back.
  const [draft] = useState(() => readDraft<any>(user?.id, orderIdParam));
  const [selectedTable, setSelectedTable] = useState(draft?.selectedTable ?? "");
  const [orderItems, setOrderItems] = useState<any[]>(draft?.orderItems ?? []);
  const [notes, setNotes] = useState(draft?.notes ?? "");
  useEffect(() => {
    if (user?.id) saveDraft(user.id, orderIdParam, { orderItems, notes, selectedTable });
  }, [user?.id, orderIdParam, orderItems, notes, selectedTable]);
  const [allTables, setAllTables] = useState<any[]>([]);
  const [forceTableSelection, setForceTableSelection] = useState(false);
  const [showAvailability, setShowAvailability] = useState(false);
  // Owner switch: colours on every item tile (on) or only on the section buttons.
  const [menuColors, setMenuColors] = useState(true);
  const [availabilityByItem, setAvailabilityByItem] = useState<
    Record<string, { status: "out" | "low" | "in_stock"; makeable: number }>
  >({});
  // "out" shows only out-of-stock items; "all" applies no stock filter.
  const [stockFilter, setStockFilter] = useState<"all" | "out">("all");
  const [isMobileSummaryOpen, setIsMobileSummaryOpen] = useState(false);
  const submitLockRef = useRef(false);

  const handleLogout = useCallback(() => {
    logout();
    router.push("/waiter/login");
  }, [logout, router]);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);

      const [
        menuResult,
        tablesResult,
        settingsResult,
        menuAvailSettingResult,
        menuColorsResult,
        sectionsResult,
      ] = await Promise.allSettled([
        api.menu.getCafeMenu(),
        api.tables.getAll(),
        api.settings.getTableSelectionSettings(),
        api.settings.getMenuAvailabilitySettings(),
        api.settings.getWaiterMenuColorsSettings(),
        api.menu.getSections(),
      ]);

      let resolvedMenuItems: any[] = [];

      if (menuResult.status === "fulfilled") {
        const menuResponse = menuResult.value;
        const rawItems = extractMenuItemsFromResponse(menuResponse);
        resolvedMenuItems = normalizeMenuItems(rawItems);
      } else {
        console.error("Failed to fetch /api/menu/cafe:", menuResult.reason);
      }

      if (resolvedMenuItems.length === 0) {
        const fallbackMenuResult = await Promise.allSettled([
          api.menu.getAll(),
        ]);
        const allMenuAttempt = fallbackMenuResult[0];
        if (allMenuAttempt.status === "fulfilled") {
          const rawItems = extractMenuItemsFromResponse(allMenuAttempt.value);
          resolvedMenuItems = normalizeMenuItems(rawItems);
        } else {
          console.error(
            "Failed to fetch /api/menu fallback:",
            allMenuAttempt.reason,
          );
        }
      }

      setMenuItems(resolvedMenuItems);
      setFilteredItems(resolvedMenuItems);
      // Without the section list (that call failed), make the sections from
      // the items so the waiter can still pick one.
      setSections(
        sectionsResult.status === "fulfilled" && sectionsResult.value.length > 0
          ? sectionsResult.value
          : sectionsFromItems(resolvedMenuItems),
      );

      if (tablesResult.status === "fulfilled") {
        const allTablesResponse = tablesResult.value as any;
        const tables = allTablesResponse?.data?.data?.tables ?? [];
        // The backend returns the raw `table_number` column; the ported UI reads
        // `table.number`. Normalize so selection doesn't produce "undefined".
        const tablesArray = Array.isArray(tables)
          ? tables
              .map((t: any) => ({ ...t, number: t.number ?? t.table_number }))
              .sort((a, b) => a.number - b.number)
          : [];
        setAllTables(tablesArray);
      }

      if (settingsResult.status === "fulfilled") {
        setForceTableSelection(
          Boolean((settingsResult.value as any)?.force_table_selection),
        );
      }

      setMenuColors(
        menuColorsResult.status !== "fulfilled" ||
          menuColorsResult.value.waiter_menu_colors !== false,
      );

      // Inventory-derived stock hints are gated by an owner toggle. Only fetch
      // (and only badge) when it's on; otherwise leave the map empty.
      const availabilityEnabled =
        menuAvailSettingResult.status === "fulfilled" &&
        Boolean(
          (menuAvailSettingResult.value as any)
            ?.show_menu_inventory_availability,
        );
      setShowAvailability(availabilityEnabled);

      if (availabilityEnabled) {
        const availabilityList = await api.inventory.getMenuAvailability();
        const map: Record<
          string,
          { status: "out" | "low" | "in_stock"; makeable: number }
        > = {};
        for (const entry of availabilityList) {
          if (!entry?.menu_item_id) continue;
          map[String(entry.menu_item_id)] = {
            status: entry.status,
            makeable: Number(entry.makeable) || 0,
          };
        }
        setAvailabilityByItem(map);
      } else {
        setAvailabilityByItem({});
        setStockFilter("all");
      }
    } catch (error) {
      console.error("Error fetching data:", error);
      toast.error("Couldn't load the menu. Check the internet and try again.");
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // The section an item is in: the same one the owner's Menu page shows it in.
  const getItemMainCategory = useCallback((item: any): string => sectionKeyOf(item, sections), [sections]);

  const inPickedSection = useCallback(
    (item: any) => selectedMainCategory === "all" || getItemMainCategory(item) === selectedMainCategory,
    [selectedMainCategory, getItemMainCategory],
  );

  // Items to show: picked section, picked group, search words, stock.
  useEffect(() => {
    const searchTerm = searchQuery.trim().toLowerCase();
    const matchesSearch = (item: any) => {
      if (!searchTerm) return true;
      const sectionName = sections.find((s) => s.slug === getItemMainCategory(item))?.name;
      return [
        item.name,
        item.category,
        item.sub_category,
        sectionName,
        item.sku,
        item.barcode,
        ...(Array.isArray(item.categories) ? item.categories.map((c: any) => c?.name) : []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(searchTerm);
    };
    setFilteredItems(
      menuItems.filter(
        (item) =>
          inPickedSection(item) &&
          (selectedCategory === "all" || groupOf(item) === selectedCategory) &&
          matchesSearch(item) &&
          (stockFilter !== "out" || availabilityByItem[String(item.id)]?.status === "out"),
      ),
    );
  }, [selectedCategory, searchQuery, menuItems, sections, inPickedSection, getItemMainCategory, stockFilter, availabilityByItem]);

  useEffect(() => {
    setSelectedCategory("all");
  }, [selectedMainCategory]);

  const addToOrder = useCallback(
    (menuItem: any) => {
      const existingItem = orderItems.find(
        (item) => item.menu_item_id === menuItem.id,
      );

      if (existingItem) {
        setOrderItems((prev) =>
          prev.map((item) =>
            item.menu_item_id === menuItem.id
              ? { ...item, quantity: item.quantity + 1 }
              : item,
          ),
        );
      } else {
        setOrderItems((prev) => [
          ...prev,
          {
            menu_item_id: menuItem.id,
            menu_item_name: menuItem.name,
            price: menuItem.price,
            main_category: menuItem.main_category || "barista",
            quantity: 1,
            predefined_notes: Array.isArray(menuItem.predefined_notes)
              ? menuItem.predefined_notes
              : Array.isArray(menuItem?.meta?.predefined_notes)
                ? menuItem.meta.predefined_notes
                : [],
          },
        ]);
      }
      // No toast: the count on the tile and the order bar show it was added.
    },
    [orderItems],
  );

  const removeFromOrder = useCallback((menuItemId: any) => {
    setOrderItems((prev) =>
      prev.filter((item) => item.menu_item_id !== menuItemId),
    );
  }, []);

  const updateQuantity = useCallback((menuItemId: any, change: number) => {
    setOrderItems((prev) =>
      prev
        .map((item) => {
          if (item.menu_item_id === menuItemId) {
            const newQuantity = item.quantity + change;
            return newQuantity > 0 ? { ...item, quantity: newQuantity } : item;
          }
          return item;
        })
        .filter((item) => item.quantity > 0),
    );
  }, []);

  const updateItemNote = useCallback((menuItemId: any, note: string) => {
    setOrderItems((prev) =>
      prev.map((item) =>
        item.menu_item_id === menuItemId ? { ...item, note } : item,
      ),
    );
  }, []);

  const calculateTotal = useCallback(() => waiterCartTotal(orderItems), [orderItems]);

  const categorizeOrderItems = useCallback(() => {
    const beverageItems: any[] = [];
    const foodItems: any[] = [];

    orderItems.forEach((item) => {
      const isBeverage = item.main_category === "barista";

      if (isBeverage) {
        beverageItems.push(item);
      } else {
        foodItems.push(item);
      }
    });

    return { beverageItems, foodItems };
  }, [orderItems]);

  const getOrderRoutingInfo = useCallback(() => {
    if (orderItems.length === 0) return null;

    const { beverageItems, foodItems } = categorizeOrderItems();

    if (foodItems.length === 0) {
      return {
        type: "beverage_only",
        message: "Drinks only. Goes straight to the cashier.",
        icon: "",
        color: "text-info bg-info/10 border-info/20",
      };
    } else if (beverageItems.length === 0) {
      return {
        type: "food_only",
        message: "Food only. Goes to the kitchen first.",
        icon: "",
        color: "text-warning bg-warning/10 border-warning/20",
      };
    } else {
      return {
        type: "mixed",
        message: `Food and drinks. The ${beverageItems.length} drink(s) go out with the food.`,
        icon: "",
        color: "text-primary bg-primary/10 border-primary/20",
      };
    }
  }, [orderItems.length, categorizeOrderItems]);

  const handleSubmitOrder = useCallback(async () => {
    if (submitLockRef.current) return;
    if (creatingOrder) return;
    submitLockRef.current = true;

    try {
      setCreatingOrder(true);

      if (orderItems.length === 0) {
        toast.error("Add at least one item first.");
        return;
      }

      if (isAddMode && orderIdParam) {
        await api.orders.addItems(orderIdParam, {
          items: buildWaiterOrderLines(orderItems),
          updated_by: user!.id,
        });
        toast.success("Items added to the order");
        setOrderItems([]);
        setNotes("");
        doneAddingItems();
        router.push("/waiter/order-history");
        return;
      }

      // Picking a table is optional unless the business turned on "needs a
      // table" (force_table_selection). Takeaway always counts as a pick.
      if (forceTableSelection && !selectedTable) {
        toast.error("Pick a table first.");
        return;
      }

      const orderData: any = {
        employee_id: user!.id,
        waiter_id: user!.id,
        created_by_id: user!.id,
        type: "cafe",
        order_type_label: !selectedTable
          ? "No table"
          : selectedTable === "takeaway"
            ? "Take Away"
            : `Table ${selectedTable}`,
        items: buildWaiterOrderLines(orderItems),
        total_amount: parseFloat(calculateTotal()),
        notes: notes.trim() || undefined,
      };

      // Nothing picked: send no table and NOT Takeaway. Only the waiter's own
      // Takeaway choice makes a takeaway order.
      if (selectedTable === "takeaway") {
        orderData.is_takeaway = true;
      } else if (selectedTable) {
        orderData.table_number = parseInt(selectedTable, 10);
      }

      await api.orders.createCafe(orderData);
      toast.success("Order sent");

      setSelectedTable("");
      setOrderItems([]);
      setNotes("");

      // Shared device: return to the login screen so the next waiter signs in.
      logout();
      router.push("/waiter/login");
    } catch (error: any) {
      console.error(
        isAddMode ? "Failed to add items:" : "Failed to create order:",
        error,
      );
      if (isAddMode && error?.response?.status === 403) {
        toast.error(
          "Only the staff member who created this order can add items to it.",
        );
      } else {
        toast.error(
          friendlyError(
            error,
            isAddMode
              ? "Couldn't add the items. Please try again."
              : "Couldn't send the order. Please try again.",
          ),
        );
      }
    } finally {
      setCreatingOrder(false);
      submitLockRef.current = false;
    }
  }, [
    creatingOrder,
    orderItems,
    notes,
    selectedTable,
    user,
    calculateTotal,
    logout,
    router,
    forceTableSelection,
    isAddMode,
    orderIdParam,
  ]);

  const formatCurrency = formatETB;

  const waiterName =
    user?.full_name || (user as any)?.name || user?.username || "Waiter";

  // The section buttons: same names, order and colours as the owner's Menu page.
  const mappedMainCategories = useMemo(
    () => waiterSections(sections, menuItems, t("No section")),
    [sections, menuItems],
  );

  // A section that is gone after a reload: back to All.
  useEffect(() => {
    if (selectedMainCategory === "all" || sections.length === 0) return;
    if (!mappedMainCategories.some((s) => s.id === selectedMainCategory)) setSelectedMainCategory("all");
  }, [mappedMainCategories, sections.length, selectedMainCategory]);

  // The smaller groups inside the picked section (Beer, Breakfast…).
  const mappedSubCategories = useMemo(() => {
    const count: Record<string, number> = {};
    for (const item of menuItems) {
      if (!inPickedSection(item)) continue;
      const g = groupOf(item);
      if (g) count[g] = (count[g] ?? 0) + 1;
    }
    return Object.entries(count).map(([id, n]) => ({ id, label: id, count: n }));
  }, [menuItems, inPickedSection]);

  const outOfStockCount = useMemo(
    () =>
      menuItems.filter(
        (item) => availabilityByItem[String(item.id)]?.status === "out",
      ).length,
    [menuItems, availabilityByItem],
  );

  return {
    getItemMainCategory,
    loading,
    isAddMode,
    existingOrder,
    menuItems,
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
    waiterName,
    mappedMainCategories,
    mappedSubCategories,
    addToOrder,
    removeFromOrder,
    updateQuantity,
    updateItemNote,
    calculateTotal,
    getOrderRoutingInfo,
    handleSubmitOrder,
    handleLogout,
    formatCurrency,
    forceTableSelection,
    showAvailability,
    menuColors,
    availabilityByItem,
    stockFilter,
    setStockFilter,
    outOfStockCount,
  };
};
