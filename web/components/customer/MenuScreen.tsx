"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { InfoIcon, SearchIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { matchesSearch } from "@/lib/ordering/menu";
import { useI18n } from "@/lib/customer/i18n";
import { sectionIcon } from "@/lib/customer/menu-look";
import type { GuestTable, Landing, Menu, MenuItem } from "@/lib/customer/types";
import { GuestHeader } from "./GuestHeader";
import { MenuItemCard } from "./MenuItemCard";

const DRINK_SECTION = /barista|drink|coffee|juice|tea|bar\b|ቡና|መጠጥ|ሻይ|ጭማቂ/i;

export function isDrinkSection(key: string, name: string): boolean {
  return DRINK_SECTION.test(key) || DRINK_SECTION.test(name);
}

// Long menus get a search button; short ones are easier to just scroll.
const SEARCH_FROM_ITEMS = 12;
// Sticky header (café row + section tabs), so jumps land below it.
const HEADER_OFFSET = 124;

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
}) {
  const { t } = useI18n();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const groups = useMemo(
    () =>
      menu.sections.flatMap((s) =>
        s.groups.map((g) => {
          const drink = isDrinkSection(s.key, s.name);
          return { ...g, sectionName: s.name, drink, Icon: sectionIcon(g.name, drink) };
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
    "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none [&_svg]:size-4";

  return (
    <div className={cn("min-h-dvh", bottomSpace ? "pb-[calc(8rem+env(safe-area-inset-bottom))]" : "pb-10")}>
      <GuestHeader landing={landing} table={table} onChangeTable={onChangeTable}>
        <div className="relative mx-auto max-w-lg">
          {searchOpen ? (
            <div className="flex items-center gap-2 px-4 pb-2.5">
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
                  className="h-10 w-full rounded-full border border-border bg-card pr-4 pl-10 text-[0.9375rem] text-foreground shadow-sm outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
                />
              </div>
              <button
                type="button"
                onClick={closeSearch}
                aria-label={t("clearSearch")}
                className="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm hover:bg-row-hover focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
                <XIcon className="size-4" />
              </button>
            </div>
          ) : groups.length > 1 || itemCount >= SEARCH_FROM_ITEMS ? (
            <nav aria-label={t("categories")}>
              <div ref={railRef} className="flex gap-2 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {itemCount >= SEARCH_FROM_ITEMS ? (
                  <button
                    type="button"
                    onClick={() => setSearchOpen(true)}
                    aria-label={t("search")}
                    className={cn(chip, "border-border bg-card px-3 text-foreground shadow-sm hover:bg-row-hover")}>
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
                            on ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card text-foreground shadow-sm hover:bg-row-hover",
                          )}>
                          <g.Icon aria-hidden />
                          {g.name}
                        </button>
                      );
                    })
                  : null}
              </div>
              {/* Fades at the edge hint that the row scrolls sideways. */}
              <div aria-hidden className="pointer-events-none absolute top-0 right-0 bottom-2.5 w-10 bg-gradient-to-l from-background to-transparent" />
            </nav>
          ) : null}
        </div>
      </GuestHeader>

      <main className="mx-auto max-w-lg px-4">
        {!canOrder || !landing.options.show_prices ? (
          <div className="space-y-3 pt-4">
            {!canOrder ? (
              <p className="flex items-start gap-2.5 rounded-xl bg-info-soft px-4 py-3 text-sm font-medium text-info">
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
              <ul className="grid grid-cols-2 gap-3">{results.map(({ item, drink, groupName }) => tile(item, drink, groupName, false))}</ul>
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
              className="pt-6">
              <h2 id={`group-title-${g.key}`} className="flex items-center gap-2 pb-3 text-lg font-semibold tracking-tight text-foreground">
                <span aria-hidden className="flex size-7 items-center justify-center rounded-lg bg-highlight/70 text-highlight-foreground">
                  <g.Icon className="size-4" />
                </span>
                {g.name}
              </h2>
              <ul className="grid grid-cols-2 gap-3">{g.items.map((item, i) => tile(item, g.drink, g.name, gi === 0 && i < 4))}</ul>
            </section>
          ))
        )}
      </main>
    </div>
  );
}
