"use client";

import React, { useEffect, useRef, useState } from "react";
import { HouseIcon, MapPin, SearchIcon, X } from "@/components/icons";
import { cn } from "@/lib/utils";

interface WaiterHeaderProps {
  onNavigateToDashboard: () => void;
  /** "Table 4", "Takeaway", or null when nothing is picked. */
  tableLabel: string | null;
  /** Nothing picked yet and the business needs a table: make the pill call out. */
  tableNeeded?: boolean;
  onOpenTablePicker: () => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
}

const ICON_BTN =
  "flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-card hover:text-foreground focus-visible:ring-4 focus-visible:ring-ring sm:size-12";

/** One calm bar: Home, where the order goes, and search. */
export const WaiterHeader: React.FC<WaiterHeaderProps> = ({
  onNavigateToDashboard,
  tableLabel,
  tableNeeded = false,
  onOpenTablePicker,
  searchQuery,
  onSearchChange,
}) => {
  // Phones: the search box opens from an icon so the bar stays roomy.
  const [searchOpen, setSearchOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) inputRef.current?.focus();
  }, [searchOpen]);

  const closeSearch = () => {
    onSearchChange("");
    setSearchOpen(false);
  };

  const renderSearch = (mobile: boolean) => (
    <div className="relative min-w-0 flex-1">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={mobile ? inputRef : undefined}
        type="text"
        value={searchQuery}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder="Search"
        aria-label="Search the menu"
        className="h-12 w-full rounded-full bg-card/90 pr-11 pl-12 text-base text-foreground shadow-soft outline-none placeholder:text-muted-foreground focus-visible:ring-4 focus-visible:ring-ring"
      />
      {searchQuery || mobile ? (
        <button
          type="button"
          onClick={closeSearch}
          aria-label="Clear search"
          className="absolute top-1/2 right-1.5 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );

  return (
    <header className="glass flex shrink-0 items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-5">
      {searchOpen ? (
        <div className="flex w-full items-center sm:hidden">{renderSearch(true)}</div>
      ) : null}

      <div className={cn("flex w-full min-w-0 items-center gap-2 sm:gap-3", searchOpen && "hidden sm:flex")}>
        <button
          type="button"
          onClick={onNavigateToDashboard}
          className="inline-flex h-12 shrink-0 items-center gap-2 rounded-full px-3 text-base font-semibold text-foreground transition-colors outline-none hover:bg-card focus-visible:ring-4 focus-visible:ring-ring sm:px-4">
          <HouseIcon className="size-5" />
          Home
        </button>

        <button
          type="button"
          onClick={onOpenTablePicker}
          className={cn(
            "inline-flex h-12 min-w-0 items-center gap-2 rounded-full px-4 text-base font-semibold transition-colors outline-none focus-visible:ring-4 focus-visible:ring-ring sm:px-5",
            tableLabel
              ? "bg-card text-foreground shadow-soft hover:bg-row-hover"
              : tableNeeded
                ? "bg-primary text-primary-foreground shadow-glow hover:bg-primary-hover"
                : "bg-highlight text-highlight-foreground hover:bg-primary hover:text-primary-foreground",
          )}>
          <MapPin className="size-5 shrink-0" />
          <span className="max-w-[9rem] truncate sm:max-w-[14rem]">{tableLabel ?? "Table"}</span>
        </button>

        <div className="hidden max-w-xl flex-1 sm:flex">{renderSearch(false)}</div>
        <div className="flex-1 sm:hidden" />

        <nav className="flex shrink-0 items-center">
          <button type="button" onClick={() => setSearchOpen(true)} aria-label="Search the menu" className={cn(ICON_BTN, "sm:hidden")}>
            <SearchIcon className="size-5" />
          </button>
        </nav>
      </div>
    </header>
  );
};

export default WaiterHeader;
