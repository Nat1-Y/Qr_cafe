"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { InfoIcon, SearchIcon, XIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { matchesSearch } from "@/lib/ordering/menu";
import { useI18n } from "@/lib/customer/i18n";
import type { GuestOrder, GuestTable, Landing, Menu, MenuItem } from "@/lib/customer/types";
import { MyOrdersCard } from "./OrderSummary";
import { GuestHeader } from "./GuestHeader";
import { MenuItemCard } from "./MenuItemCard";
import { GuestNytCard } from "@/components/brand/nyt-promo";

const DRINK_SECTION = /barista|drink|coffee|juice|tea|bar\b|ቡና|መጠጥ|ሻይ|ጭማቂ/i;

export function isDrinkSection(key: string, name: string): boolean {
  return DRINK_SECTION.test(key) || DRINK_SECTION.test(name);
}

// Long menus get a search button; short ones are easier to just scroll.
const SEARCH_FROM_ITEMS = 12;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The picture menu: section tabs at the top ("All" shows every section, a
 * section tab shows only that one), then each shown section as a grid of
 * big tiles, two to a row (about four dishes on a phone screen at once).
 */
export function MenuScreen({
  landing,
  menu,
  table,
  canOrder,
  qtyById,
  onChangeTable,
  onOpenItem,
  onAdd,
  onLess,
  bottomSpace,
  orders,
  onOpenOrders,
}: {
  landing: Landing;
  menu: Menu;
  table: GuestTable | null;
  canOrder: boolean;
  qtyById: Map<string, number>;
  onChangeTable: () => void;
  onOpenItem: (item: MenuItem, drink: boolean, groupName: string) => void;
  onAdd: (item: MenuItem) => void;
  onLess: (item: MenuItem) => void;
  bottomSpace: boolean;
  /** This guest's orders this visit; shown as a card at the top once there are any. */
  orders: GuestOrder[];
  onOpenOrders: () => void;
}) {
  const { t } = useI18n();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const groups = useMemo(
    () =>
      menu.sections.flatMap((s) =>
        s.groups.map((g) => {
          const drink = isDrinkSection(s.key, s.name);
          return { ...g, sectionName: s.name, drink };
        }),
      ),
    [menu],
  );
  const itemCount = useMemo(() => groups.reduce((n, g) => n + g.items.length, 0), [groups]);
  // null = "All": every section shows. A key = only that section shows.
  const [active, setActive] = useState<string | null>(null);
  const activeKey = active != null && groups.some((g) => g.key === active) ? active : null;
  const shown = activeKey ? groups.filter((g) => g.key === activeKey) : groups;
  const railRef = useRef<HTMLDivElement>(null);

  const searching = searchOpen && query.trim().length > 0;
  const results = useMemo(() => {
    if (!searching) return [];
    return groups.flatMap((g) =>
      g.items
        .filter((i) => matchesSearch(query, i.name, i.description, g.name, g.sectionName))
        .map((item) => ({ item, drink: g.drink, groupName: g.name })),
    );
  }, [groups, query, searching]);

  // Keep the chosen tab in view inside the rail.
  useEffect(() => {
    if (!railRef.current) return;
    const chip = railRef.current.querySelector<HTMLElement>(`[data-chip="${CSS.escape(activeKey ?? "__all")}"]`);
    chip?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", inline: "center", block: "nearest" });
  }, [activeKey]);

  // Show one section (or all of them) and go back to the top of the menu.
  const pick = useCallback((key: string | null) => {
    setActive(key);
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, []);

  const closeSearch = () => {
    setSearchOpen(false);
    setQuery("");
  };

  const tile = (item: MenuItem, drink: boolean, groupName: string, priority: boolean) => (
    <MenuItemCard
      key={item.id}
      item={item}
      drink={drink}
      groupName={groupName}
      canOrder={canOrder}
      showPrice={landing.options.show_prices}
      inOrder={qtyById.get(item.id) ?? 0}
      priority={priority}
      onOpen={(i) => onOpenItem(i, drink, groupName)}
      onAdd={onAdd}
      onLess={onLess}
    />
  );

  const chip =
    "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none [&_svg]:size-4";

  return (
    <div className={cn("min-h-dvh", bottomSpace ? "pb-[calc(8rem+env(safe-area-inset-bottom))]" : "pb-10")}>
      <GuestHeader landing={landing} table={table} onChangeTable={onChangeTable}>
        <div className="relative mx-auto max-w-lg">
          {searchOpen ? (
            <div className="flex items-center gap-2 px-4 pt-1 pb-3">
              <div className="relative min-w-0 flex-1">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <input
                  autoFocus
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("search")}
                  aria-label={t("search")}
                  enterKeyHint="search"
                  className="h-11 w-full rounded-full bg-card pr-4 pl-10 text-[0.9375rem] text-foreground shadow-soft outline-none placeholder:text-muted-foreground focus-visible:ring-4 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
                />
              </div>
              <button
                type="button"
                onClick={closeSearch}
                aria-label={t("clearSearch")}
                className="flex size-11 shrink-0 items-center justify-center rounded-full bg-card text-foreground shadow-soft hover:text-primary focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
                <XIcon className="size-4" />
              </button>
            </div>
          ) : groups.length > 1 || itemCount >= SEARCH_FROM_ITEMS ? (
            <nav aria-label={t("categories")}>
              <div ref={railRef} className="flex gap-1.5 overflow-x-auto px-4 pt-1 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {itemCount >= SEARCH_FROM_ITEMS ? (
                  <button
                    type="button"
                    onClick={() => setSearchOpen(true)}
                    aria-label={t("search")}
                    className={cn(chip, "bg-card px-3 text-foreground shadow-soft hover:text-primary")}>
                    <SearchIcon aria-hidden />
                  </button>
                ) : null}
                {groups.length > 1
                  ? [{ key: null as string | null, name: t("allSections") }, ...groups].map((g) => {
                      const on = g.key === activeKey;
                      return (
                        <button
                          key={g.key ?? "__all"}
                          type="button"
                          data-chip={g.key ?? "__all"}
                          aria-current={on ? "true" : undefined}
                          onClick={() => pick(g.key)}
                          className={cn(
                            chip,
                            on ? "bg-card font-semibold text-primary shadow-soft" : "text-muted-foreground hover:bg-card/70 hover:text-foreground",
                          )}>
                          {g.name}
                        </button>
                      );
                    })
                  : null}
              </div>
              {/* Fades at the edge hint that the row scrolls sideways. */}
              <div aria-hidden className="pointer-events-none absolute top-0 right-0 bottom-0 w-8 bg-gradient-to-l from-white/80 to-transparent" />
            </nav>
          ) : null}
        </div>
      </GuestHeader>

      <main className="mx-auto max-w-lg px-4">
        {!searchOpen && orders.length > 0 ? (
          <div className="pt-4">
            <MyOrdersCard orders={orders} showPrices={landing.options.show_prices} onOpen={onOpenOrders} />
          </div>
        ) : null}
        {!canOrder || !landing.options.show_prices ? (
          <div className="space-y-3 pt-4">
            {!canOrder ? (
              <p className="flex items-start gap-2.5 rounded-2xl bg-info-soft px-4 py-3 text-sm font-medium text-info">
                <InfoIcon className="mt-px size-4 shrink-0" aria-hidden />
                {t("viewOnly")}
              </p>
            ) : null}
            {!landing.options.show_prices ? <p className="text-sm text-muted-foreground">{t("pricesHidden")}</p> : null}
          </div>
        ) : null}

        {searchOpen ? (
          <section aria-live="polite" className="pt-5">
            {!searching ? null : results.length === 0 ? (
              <p className="py-12 text-center text-[0.9375rem] text-muted-foreground">{t("noResults", { q: query.trim() })}</p>
            ) : (
              <ul className="grid grid-cols-2 gap-x-4 gap-y-8">{results.map(({ item, drink, groupName }) => tile(item, drink, groupName, false))}</ul>
            )}
          </section>
        ) : (
          shown.map((g, gi) => (
            <section
              key={g.key}
              id={`group-${g.key}`}
              aria-labelledby={`group-title-${g.key}`}
              className="pt-12 first:pt-7">
              <h2 id={`group-title-${g.key}`} className="flex items-baseline justify-between gap-3 pb-5 text-[1.375rem] leading-tight font-medium tracking-tight text-foreground">
                {g.name}
                <span className="text-sm font-normal text-muted-foreground tabular-nums">{g.items.length}</span>
              </h2>
              <ul className="grid grid-cols-2 gap-x-4 gap-y-8">{g.items.map((item, i) => tile(item, g.drink, g.name, gi === 0 && i < 4))}</ul>
            </section>
          ))
        )}
        {/* End of the menu: a quiet word from the people who made it. */}
        {!searchOpen && groups.length > 0 ? <GuestNytCard placement="guest-menu" className="mt-16" /> : null}
      </main>
    </div>
  );
}
