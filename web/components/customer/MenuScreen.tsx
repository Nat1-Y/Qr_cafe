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
// Sticky header (café row + section tabs), so jumps land below it.
const HEADER_OFFSET = 132;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The picture menu: section tabs at the top, then every section as a grid of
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
  const [active, setActive] = useState<string | null>(null);
  const activeKey = active ?? groups[0]?.key ?? null;
  const railRef = useRef<HTMLDivElement>(null);
  const programmatic = useRef(0);

  const searching = searchOpen && query.trim().length > 0;
  const results = useMemo(() => {
    if (!searching) return [];
    return groups.flatMap((g) =>
      g.items
        .filter((i) => matchesSearch(query, i.name, i.description, g.name, g.sectionName))
        .map((item) => ({ item, drink: g.drink, groupName: g.name })),
    );
  }, [groups, query, searching]);

  // Scroll-spy: the section nearest the top (under the sticky header) is active.
  useEffect(() => {
    if (searchOpen) return;
    const sections = groups
      .map((g) => document.getElementById(`group-${g.key}`))
      .filter((el): el is HTMLElement => el != null);
    if (sections.length === 0) return;
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const key = e.target.getAttribute("data-key") ?? "";
          if (e.isIntersecting) visible.set(key, e.boundingClientRect.top);
          else visible.delete(key);
        }
        if (Date.now() < programmatic.current) return;
        let best: string | null = null;
        let bestTop = Infinity;
        for (const [key, top] of visible) {
          if (top < bestTop) {
            bestTop = top;
            best = key;
          }
        }
        if (best) setActive(best);
      },
      { rootMargin: `-${HEADER_OFFSET + 10}px 0px -55% 0px`, threshold: 0 },
    );
    sections.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [groups, searchOpen]);

  // Keep the active tab in view inside the rail.
  useEffect(() => {
    if (!activeKey || !railRef.current) return;
    const chip = railRef.current.querySelector<HTMLElement>(`[data-chip="${CSS.escape(activeKey)}"]`);
    chip?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", inline: "center", block: "nearest" });
  }, [activeKey]);

  const jumpTo = useCallback((key: string) => {
    const el = document.getElementById(`group-${key}`);
    if (!el) return;
    programmatic.current = Date.now() + 800;
    setActive(key);
    el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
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
                  ? groups.map((g) => {
                      const on = g.key === activeKey;
                      return (
                        <button
                          key={g.key}
                          type="button"
                          data-chip={g.key}
                          aria-current={on ? "true" : undefined}
                          onClick={() => jumpTo(g.key)}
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
          groups.map((g, gi) => (
            <section
              key={g.key}
              id={`group-${g.key}`}
              data-key={g.key}
              aria-labelledby={`group-title-${g.key}`}
              style={{ scrollMarginTop: HEADER_OFFSET }}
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
