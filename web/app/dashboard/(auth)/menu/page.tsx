"use client";

import { t } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";
import { Layers as LayersIcon, PlusIcon, SmartphoneIcon, UploadIcon, UtensilsIcon } from "@/components/icons";

import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/page-header";
import { Menu, Recipes } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { CategoryPicture, MenuItemCard, MenuItemCardSkeleton } from "@/components/menu/menu-item-card";
import { ItemDialog } from "@/components/menu/item-dialog";
import { RecipeDialog } from "@/components/menu/recipe-dialog";
import { GroupsDialog } from "@/components/menu/groups-dialog";
import {
  NO_CATEGORY,
  categoryTone,
  listedCategory,
  searchText,
  type MenuCategory,
  type MenuItem,
  type MenuSection,
  type RecipeInfo,
} from "@/components/menu/menu-theme";

const ALL = "__all__";

export default function MenuPage() {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [sections, setSections] = useState<MenuSection[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [recipes, setRecipes] = useState<Record<string, RecipeInfo>>({});
  const [loading, setLoading] = useState(true);

  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string>(ALL);

  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [itemOpen, setItemOpen] = useState(false);
  // A new key each time the item form opens, so it starts fresh.
  const [itemKey, setItemKey] = useState(0);
  const [recipeItem, setRecipeItem] = useState<{ id: string; name: string } | null>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [toDelete, setToDelete] = useState<MenuItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadRecipes = useCallback(
    () =>
      Recipes.list()
        .then((rows: { menu_item_id: string; is_active?: boolean; ingredients?: unknown[] }[]) => {
          const map: Record<string, RecipeInfo> = {};
          for (const r of rows) {
            map[String(r.menu_item_id)] = {
              ingredients: (r.ingredients ?? []).length,
              active: r.is_active !== false,
            };
          }
          setRecipes(map);
        })
        .catch(() => setRecipes({})),
    [],
  );

  const load = useCallback(
    () =>
      Promise.all([Menu.items(), Menu.departments(), Menu.categories(), loadRecipes()])
        .then(([i, d, c]) => {
          setItems(i);
          setSections(d);
          setCategories(c);
        })
        .catch((e) => toast.error(friendlyError(e)))
        .finally(() => setLoading(false)),
    [loadRecipes],
  );

  useEffect(() => {
    load();
  }, [load]);

  const sectionName = useCallback(
    (slug: string | null) => sections.find((s) => s.slug === slug)?.name ?? undefined,
    [sections],
  );

  // An item's group: its category from the Categories list, else NO_CATEGORY.
  const groupOf = useCallback(
    (it: MenuItem) => listedCategory(it.category, categories) ?? NO_CATEGORY,
    [categories],
  );

  // How many items each listed category has.
  const countByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const it of items) {
      const key = groupOf(it);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [items, groupOf]);

  // Only the categories from the Categories list, then "No category".
  const categoryOrder = useMemo(() => {
    const all = categories.map((c) => c.name);
    if (countByCategory[NO_CATEGORY]) all.push(NO_CATEGORY);
    return all;
  }, [categories, countByCategory]);

  const shown = useMemo(() => {
    const term = searchText(query);
    return items
      .filter((it) => picked === ALL || groupOf(it) === picked)
      .filter(
        (it) =>
          !term ||
          searchText(it.name).includes(term) ||
          searchText(it.category).includes(term),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items, picked, query, groupOf]);

  // With "All" and no search, the menu is shown in category groups.
  const groups = useMemo(() => {
    if (picked !== ALL || query.trim()) return null;
    return categoryOrder
      .map((name) => ({
        name,
        items: shown.filter((it) => groupOf(it) === name),
      }))
      .filter((g) => g.items.length > 0);
  }, [picked, query, categoryOrder, shown, groupOf]);

  function openNew() {
    setEditing(null);
    setItemKey((k) => k + 1);
    setItemOpen(true);
  }

  function openEdit(it: MenuItem) {
    setEditing({ ...it, predefined_notes: it.predefined_notes ?? [] });
    setItemKey((k) => k + 1);
    setItemOpen(true);
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await Menu.remove(toDelete.id);
      toast.success(`${toDelete.name} deleted`);
      setToDelete(null);
      await load();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setDeleting(false);
    }
  }

  const card = (it: MenuItem) => (
    <MenuItemCard
      key={it.id}
      item={{ ...it, category: listedCategory(it.category, categories) }}
      sectionName={sectionName(it.main_category)}
      recipe={recipes[it.id]}
      onEdit={() => openEdit(it)}
      onRecipe={() => setRecipeItem({ id: it.id, name: it.name })}
      onDelete={() => setToDelete(it)}
    />
  );

  const grid = "grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Menu"
        description={loading ? "Loading…" : `${items.length} item${items.length === 1 ? "" : "s"} on your menu`}
        action={
          <Button size="lg" onClick={openNew}>
            <PlusIcon />
            Add item
          </Button>
        }
      />

      {/* Search, then the category choices */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <SearchInput
            wrapperClassName="sm:max-w-md"
            className="h-12 text-base"
            placeholder="Find an item…"
            aria-label="Find an item"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-1 sm:ml-auto">
            <Button variant="ghost" onClick={() => setGroupsOpen(true)}>
              <LayersIcon />
              Categories
            </Button>
            <Button variant="ghost" asChild>
              <Link href="/dashboard/menu/guest">
                <SmartphoneIcon />
                Guest menu &amp; photos
              </Link>
            </Button>
            <Button variant="ghost" asChild>
              <Link href="/dashboard/menu/bulk-import">
                <UploadIcon />
                Add many
              </Link>
            </Button>
          </div>
        </div>

        {!loading && items.length > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show category">
            <CategoryChip chosen={picked === ALL} count={items.length} onClick={() => setPicked(ALL)}>
              All
            </CategoryChip>
            {categoryOrder.map((name) => (
              <CategoryChip
                key={name}
                name={name}
                chosen={picked === name}
                count={countByCategory[name] ?? 0}
                onClick={() => setPicked(picked === name ? ALL : name)}>
                {name}
              </CategoryChip>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className={grid}>
          {Array.from({ length: 6 }, (_, i) => (
            <MenuItemCardSkeleton key={i} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyMenu onAdd={openNew} />
      ) : shown.length === 0 ? (
        <div className="rounded-card bg-card/70 px-6 py-14 text-center shadow-soft">
          <p className="text-lg font-semibold text-foreground">No item found</p>
          <p className="mt-1 text-sm text-muted-foreground">Check the spelling, or pick “All”.</p>
          <Button
            variant="outline"
            className="mt-5"
            onClick={() => {
              setQuery("");
              setPicked(ALL);
            }}>
            Show all items
          </Button>
        </div>
      ) : groups ? (
        <div className="space-y-10">
          {groups.map((g) => (
            <CategoryGroup key={g.name} name={g.name} count={g.items.length}>
              <div className={grid}>{g.items.map(card)}</div>
            </CategoryGroup>
          ))}
        </div>
      ) : (
        <div className={grid}>{shown.map(card)}</div>
      )}

      <ItemDialog
        key={itemKey}
        open={itemOpen}
        onOpenChange={setItemOpen}
        item={editing}
        defaultCategory={picked !== ALL && picked !== NO_CATEGORY ? picked : undefined}
        categories={categories}
        sections={sections}
        onCategoryAdded={() => Menu.categories().then(setCategories).catch(() => {})}
        onSaved={(saved, isNew) => {
          load();
          if (isNew && saved.id) {
            toast(`Want ${saved.name} to use store items?`, {
              action: { label: "Add recipe", onClick: () => setRecipeItem(saved) },
            });
          }
        }}
      />

      <RecipeDialog
        key={recipeItem?.id ?? "none"}
        menuItem={recipeItem}
        open={!!recipeItem}
        onOpenChange={(v) => !v && setRecipeItem(null)}
        onSaved={loadRecipes}
      />

      <GroupsDialog
        open={groupsOpen}
        onOpenChange={setGroupsOpen}
        categories={categories}
        sections={sections}
        countByCategory={countByCategory}
        onChanged={load}
      />

      <Dialog open={!!toDelete} onOpenChange={(v) => !v && setToDelete(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Delete {name}?", { name: toDelete?.name })}</DialogTitle>
            <DialogDescription>
              It leaves the menu, and its recipe and guest photo go too. Old orders stay as they are.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="lg" onClick={() => setToDelete(null)}>
              Keep it
            </Button>
            <Button
              size="lg"
              className="bg-destructive text-white shadow-none hover:bg-destructive/90"
              disabled={deleting}
              onClick={confirmDelete}>
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CategoryChip({
  name,
  chosen,
  count,
  onClick,
  children,
}: {
  /** Category name, for its colour (none = "All"). */
  name?: string;
  chosen: boolean;
  count: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const tone = name ? categoryTone(name) : null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={chosen}
      className={cn(
        "inline-flex h-11 items-center gap-2 rounded-full pr-2 pl-4 text-sm font-semibold outline-none transition-colors",
        "focus-visible:ring-4 focus-visible:ring-ring",
        chosen
          ? cn("text-white shadow-soft", tone ? tone.bold : "bg-primary")
          : "bg-card text-foreground shadow-soft hover:bg-primary/[0.05]",
      )}>
      {tone && !chosen && <span className={cn("size-2.5 rounded-full", tone.dot)} aria-hidden />}
      {children}
      <span
        className={cn(
          "grid h-7 min-w-7 place-items-center rounded-full px-2 text-xs tabular-nums",
          chosen ? "bg-white/25" : "bg-muted text-muted-foreground",
        )}>
        {count}
      </span>
    </button>
  );
}

function CategoryGroup({ name, count, children }: { name: string; count: number; children: React.ReactNode }) {
  const tone = categoryTone(name);
  return (
    <section aria-label={name} className="space-y-4">
      <div className="flex items-center gap-3">
        <span className={cn("grid size-10 place-items-center rounded-2xl", tone.tile)}>
          <CategoryPicture name={name} className={cn("size-5", tone.ink)} />
        </span>
        <h2 className="text-xl font-semibold text-foreground">{name}</h2>
        <span className="text-sm text-muted-foreground">{count}</span>
      </div>
      {children}
    </section>
  );
}

function EmptyMenu({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="flex flex-col items-center rounded-card bg-card/70 px-6 py-16 text-center shadow-soft">
      <span className="breath grid size-20 place-items-center rounded-full bg-[#e4f1fe]">
        <UtensilsIcon className="size-9 text-[#0b72d0]" />
      </span>
      <p className="mt-5 text-xl font-semibold text-foreground">Your menu is empty</p>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        Add the first thing you sell. It takes a few seconds.
      </p>
      <Button size="lg" className="mt-6" onClick={onAdd}>
        <PlusIcon />
        Add item
      </Button>
    </div>
  );
}
