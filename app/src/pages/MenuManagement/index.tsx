import { t } from "@/i18n";
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from "@/i18n/toast";
import { Plus, Upload, Utensils } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import PageHeader from '@/components/layout/PageHeader';
import OfflineBanner from '@/components/OfflineBanner';
import { cn } from '@/lib/utils';

import { useMenuData } from './hooks/useMenuData';
import MenuFormDialog from './components/MenuFormDialog';
import { CategoryPicture, MenuItemCard, MenuItemCardSkeleton } from './components/MenuItemCard';
import { RecipeDialog } from './components/RecipeDialog';
import { NO_CATEGORY, categoryOf, categoryTone, listedCategory, searchText } from './components/menu-look';
import { MenuItem } from './types';

const ALL = '__all__';

/** The owner's Menu: the same calm card layout as the web owner Menu page. */
const MenuManagement = () => {
  const navigate = useNavigate();
  const {
    loading,
    menuItems,
    dialogOpen,
    setDialogOpen,
    selectedItem,
    formData,
    setFormData,
    syncStatus,
    shouldShowSubCat,
    availableCategories,
    mainCategories,
    openAdd,
    openEdit,
    handleSubmit,
    handleAddMainCategory,
    handleAddCategory,
    deleteItem,
    recipesMap,
    inventoryItems,
    stockLocations,
    saveRecipe,
    deleteRecipe,
  } = useMenuData();

  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string>(ALL);
  // A new key each time the item form opens, so it starts fresh.
  const [formKey, setFormKey] = useState(0);
  const [recipeItem, setRecipeItem] = useState<MenuItem | null>(null);
  const [toDelete, setToDelete] = useState<MenuItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const online = syncStatus.online;

  const sectionName = (slug?: string | null) => {
    const s = mainCategories.find((m) => m.slug === slug);
    return s ? s.name.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase()) : undefined;
  };

  // How many items each listed category has.
  const countByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const it of menuItems) {
      const key = categoryOf(it, availableCategories);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [menuItems, availableCategories]);

  // Only the categories from the Categories list, then "No category".
  const categoryOrder = useMemo(() => {
    const names = [...availableCategories];
    if (countByCategory[NO_CATEGORY]) names.push(NO_CATEGORY);
    return names;
  }, [availableCategories, countByCategory]);

  const shown = useMemo(() => {
    const term = searchText(query);
    return menuItems
      .filter((it) => picked === ALL || categoryOf(it, availableCategories) === picked)
      .filter(
        (it) =>
          !term ||
          searchText(it.name).includes(term) ||
          searchText(it.category).includes(term) ||
          searchText(it.sku).includes(term) ||
          searchText(it.barcode).includes(term),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [menuItems, picked, query, availableCategories]);

  // With "All" and no search, the menu is shown in category groups.
  const groups = useMemo(() => {
    if (picked !== ALL || query.trim()) return null;
    return categoryOrder
      .map((name) => ({ name, items: shown.filter((it) => categoryOf(it, availableCategories) === name) }))
      .filter((g) => g.items.length > 0);
  }, [picked, query, categoryOrder, shown, availableCategories]);

  // Menu changes go straight to the server, so they need the internet.
  const needOnline = (then: () => void) => () => {
    if (!online) {
      toast.error('No internet. Connect to change the menu.');
      return;
    }
    then();
  };

  const startAdd = needOnline(() => {
    setFormKey((k) => k + 1);
    openAdd(picked !== ALL && picked !== NO_CATEGORY ? picked : '');
  });

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    const done = await deleteItem(toDelete.id);
    setDeleting(false);
    if (done) setToDelete(null);
  }

  const card = (it: MenuItem) => (
    <MenuItemCard
      key={it.id}
      item={{ ...it, category: listedCategory(it.category, availableCategories) ?? '' }}
      sectionName={sectionName(it.main_category)}
      recipe={recipesMap[it.id] ?? null}
      onEdit={needOnline(() => {
        setFormKey((k) => k + 1);
        openEdit(it);
      })}
      onRecipe={needOnline(() => setRecipeItem(it))}
      onDelete={needOnline(() => setToDelete(it))}
    />
  );

  const grid = 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4';

  return (
    <div className="space-y-6 p-4 md:p-8">
      <PageHeader
        title="Menu"
        description={loading ? 'Loading…' : `${menuItems.length} item${menuItems.length === 1 ? '' : 's'} on your menu`}
        actions={
          <Button size="lg" onClick={startAdd} disabled={!online}>
            <Plus />
            Add item
          </Button>
        }
      />

      <OfflineBanner online={online} />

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
          <Button
            variant="ghost"
            className="sm:ml-auto"
            onClick={() => navigate('/dashboard/menu/bulk-import')}
            disabled={!online}
          >
            <Upload />
            Add many
          </Button>
        </div>

        {!loading && menuItems.length > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show category">
            <CategoryChip chosen={picked === ALL} count={menuItems.length} onClick={() => setPicked(ALL)}>
              All
            </CategoryChip>
            {categoryOrder.map((name) => (
              <CategoryChip
                key={name}
                name={name}
                chosen={picked === name}
                count={countByCategory[name] ?? 0}
                onClick={() => setPicked(picked === name ? ALL : name)}
              >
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
      ) : menuItems.length === 0 ? (
        <EmptyMenu onAdd={startAdd} online={online} />
      ) : shown.length === 0 ? (
        <div className="rounded-card bg-card/70 px-6 py-14 text-center shadow-soft">
          <p className="text-lg font-semibold text-foreground">No item found</p>
          <p className="mt-1 text-sm text-muted-foreground">Check the spelling, or pick “All”.</p>
          <Button
            variant="outline"
            className="mt-5"
            onClick={() => {
              setQuery('');
              setPicked(ALL);
            }}
          >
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

      <MenuFormDialog
        key={formKey}
        dialogOpen={dialogOpen}
        setDialogOpen={setDialogOpen}
        selectedItem={selectedItem}
        formData={formData}
        setFormData={setFormData}
        handleSubmit={handleSubmit}
        shouldShowSubCat={shouldShowSubCat}
        availableCategories={availableCategories}
        mainCategories={mainCategories}
        onAddMainCategory={handleAddMainCategory}
        onAddCategory={handleAddCategory}
      />

      <RecipeDialog
        key={recipeItem?.id ?? 'none'}
        menuItem={recipeItem ? { id: String(recipeItem.id), name: recipeItem.name } : null}
        recipe={recipeItem ? (recipesMap[recipeItem.id] ?? null) : null}
        storeItems={inventoryItems}
        locations={stockLocations}
        open={!!recipeItem}
        onOpenChange={(v) => !v && setRecipeItem(null)}
        onSave={(payload) => saveRecipe(String(recipeItem!.id), payload)}
        onDelete={() => deleteRecipe(String(recipeItem!.id))}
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
              onClick={confirmDelete}
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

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
        'inline-flex h-11 items-center gap-2 rounded-full pl-4 pr-2 text-sm font-semibold outline-none transition-colors',
        'focus-visible:ring-4 focus-visible:ring-ring',
        chosen
          ? cn('text-white shadow-soft', tone ? tone.bold : 'bg-primary')
          : 'bg-card text-foreground shadow-soft hover:bg-primary/[0.05]',
      )}
    >
      {tone && !chosen && <span className={cn('size-2.5 rounded-full', tone.dot)} aria-hidden />}
      {children}
      <span
        className={cn(
          'grid h-7 min-w-7 place-items-center rounded-full px-2 text-xs tabular-nums',
          chosen ? 'bg-white/25' : 'bg-muted text-muted-foreground',
        )}
      >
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
        <span className={cn('grid size-10 place-items-center rounded-2xl', tone.tile)}>
          <CategoryPicture name={name} className={cn('size-5', tone.ink)} />
        </span>
        <h2 className="text-xl font-semibold text-foreground">{name}</h2>
        <span className="text-sm text-muted-foreground">{count}</span>
      </div>
      {children}
    </section>
  );
}

function EmptyMenu({ onAdd, online }: { onAdd: () => void; online: boolean }) {
  return (
    <div className="flex flex-col items-center rounded-card bg-card/70 px-6 py-16 text-center shadow-soft">
      <span className="breath grid size-20 place-items-center rounded-full bg-[#e4f1fe]">
        <Utensils className="size-9 text-[#0b72d0]" />
      </span>
      <p className="mt-5 text-xl font-semibold text-foreground">Your menu is empty</p>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">Add the first thing you sell. It takes a few seconds.</p>
      <Button size="lg" className="mt-6" onClick={onAdd} disabled={!online}>
        <Plus />
        Add item
      </Button>
    </div>
  );
}

export default MenuManagement;
