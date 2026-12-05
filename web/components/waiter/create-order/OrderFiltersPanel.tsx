"use client";

import React from "react";
import { CheckIcon, PackageX } from "@/components/icons";
import { cn } from "@/lib/utils";
import { departmentColors } from "@/lib/ordering/department-colors";

type Option = { id: string; label: string; count: number };

interface OrderFiltersPanelProps {
  selectedMainCategory: string;
  onSelectMainCategory: (cat: string) => void;
  mainCategories: Option[];
  selectedSubCategory: string;
  onSelectSubCategory: (cat: string) => void;
  subCategories: Option[];
  showSubCategories: boolean;
  // Out-of-stock filter (only when the owner turned stock hints on and
  // at least one item is out).
  showStockFilter?: boolean;
  stockFilterActive?: boolean;
  onToggleStockFilter?: () => void;
  outOfStockCount?: number;
}

const ROW =
  "-mx-3 flex gap-2 overflow-x-auto px-3 py-1.5 [scrollbar-width:none] sm:-mx-5 sm:px-5 [&::-webkit-scrollbar]:hidden";
const CHIP =
  "inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-5 text-[15px] font-medium transition-colors outline-none select-none [touch-action:manipulation] focus-visible:ring-4 focus-visible:ring-ring";
const CHIP_OFF = "bg-card/80 text-foreground shadow-soft hover:bg-card";
const CHIP_ON = "bg-primary text-primary-foreground shadow-glow";
const SMALL = "inline-flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-4 focus-visible:ring-ring";
const SMALL_OFF = "text-muted-foreground hover:bg-card/80 hover:text-foreground";
const SMALL_ON = "bg-highlight text-highlight-foreground";

/** "hot-drinks" → "Hot drinks". */
const pretty = (label: string) => {
  const s = String(label || "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
};

/**
 * Menu groups as rows of chips: one tap, no menus to open. With one big
 * group only, its smaller groups become the main row.
 */
const OrderFiltersPanel: React.FC<OrderFiltersPanelProps> = ({
  selectedMainCategory,
  onSelectMainCategory,
  mainCategories,
  selectedSubCategory,
  onSelectSubCategory,
  subCategories,
  showSubCategories,
  showStockFilter = false,
  stockFilterActive = false,
  onToggleStockFilter,
  outOfStockCount = 0,
}) => {
  const showMains = mainCategories.length > 1;
  const colors = React.useMemo(() => departmentColors(mainCategories.map((c) => c.id)), [mainCategories]);
  const subs = showSubCategories && subCategories.length > 1 ? [{ id: "all", label: "All", count: 0 }, ...subCategories] : [];

  const stockChip = showStockFilter ? (
    <button
      type="button"
      aria-pressed={stockFilterActive}
      onClick={onToggleStockFilter}
      className={cn(
        CHIP,
        stockFilterActive ? "bg-destructive text-destructive-foreground" : "bg-destructive-soft text-destructive",
      )}>
      <PackageX className="size-4" />
      Out of stock · {outOfStockCount}
    </button>
  ) : null;

  const subChips = (big: boolean) =>
    subs.map((c) => {
      const on = selectedSubCategory === c.id;
      return (
        <button
          key={c.id}
          type="button"
          aria-pressed={on}
          onClick={() => onSelectSubCategory(c.id)}
          className={big ? cn(CHIP, on ? CHIP_ON : CHIP_OFF) : cn(SMALL, on ? SMALL_ON : SMALL_OFF)}>
          {pretty(c.label)}
        </button>
      );
    });

  if (!showMains) {
    if (subs.length === 0 && !stockChip) return null;
    return (
      <div className={cn(ROW, "shrink-0")}>
        {subChips(true)}
        {stockChip}
      </div>
    );
  }

  return (
    <div className="shrink-0 space-y-1">
      <div className={ROW}>
        <button
          type="button"
          aria-pressed={selectedMainCategory === "all"}
          onClick={() => onSelectMainCategory("all")}
          className={cn(CHIP, selectedMainCategory === "all" ? CHIP_ON : CHIP_OFF)}>
          All
        </button>
        {mainCategories.map((c) => {
          // Each department wears its own bold colour; the picked one gets a
          // tick and a ring so it stands out from the rest.
          const on = selectedMainCategory === c.id;
          const color = colors[c.id];
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              onClick={() => onSelectMainCategory(c.id)}
              style={{ backgroundColor: color, ...(on ? { boxShadow: `0 0 0 3px var(--background), 0 0 0 6px ${color}` } : {}) }}
              className={cn(
                CHIP,
                "font-semibold text-white shadow-soft",
                on ? "" : selectedMainCategory !== "all" && "opacity-75 hover:opacity-100",
              )}>
              {on ? <CheckIcon className="size-4" /> : null}
              {pretty(c.label)}
            </button>
          );
        })}
        {stockChip}
      </div>
      {subs.length > 0 ? <div className={cn(ROW, "py-0.5")}>{subChips(false)}</div> : null}
    </div>
  );
};

export default OrderFiltersPanel;
