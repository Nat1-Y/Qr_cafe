"use client";

import { t, tn } from "@/lib/i18n";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "@/lib/i18n/toast";
import { ArrowLeftIcon, PencilIcon, PlusIcon, SmartphoneIcon, Trash2Icon, UploadIcon, UtensilsIcon } from "@/components/icons";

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
import { departmentTile } from "@/lib/ordering/department-colors";
import { matchesSearch } from "@/lib/ordering/menu";
import {
  NO_SECTION,
  NO_SECTION_COLOR,
  sectionColors,
  sectionKeyOf,
  visibleSections,
  type GuestGroup,
  type MenuSection,
} from "@/lib/menu-sections";
import { MenuItemCard } from "@/components/menu/menu-item-card";
import { ItemDialog } from "@/components/menu/item-dialog";
import { RecipeDialog } from "@/components/menu/recipe-dialog";
import { SectionDialog } from "@/components/menu/section-dialog";
import { DeleteSectionDialog, RenameSectionDialog } from "@/components/menu/section-edit-dialogs";
import { SectionPicture, SectionTile, TileShine } from "@/components/menu/section-tile";
import type { MenuItem, RecipeInfo } from "@/components/menu/menu-theme";

const SECTION_GRID = "grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4";
const ITEM_GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4 2xl:grid-cols-5";

export default function MenuPage() {
  return (
    <Suspense>
      <MenuSections />
    </Suspense>
  );
}

/**
 * The owner's Menu, in two easy steps: tap a section (big, in the colour the
 * waiter sees), then tap an item to change it. The open section is in the
 * address (?section=bar1), so the phone's Back button goes back to the
 * sections.
 */
function MenuSections() {
  const router = useRouter();
  const openKey = useSearchParams().get("section");

  const [items, setItems] = useState<MenuItem[]>([]);
  const [allSections, setAllSections] = useState<MenuSection[]>([]);
  const [groups, setGroups] = useState<GuestGroup[]>([]);
  const [recipes, setRecipes] = useState<Record<string, RecipeInfo>>({});
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [itemOpen, setItemOpen] = useState(false);
  // A new key each time the item form opens, so it starts fresh.
  const [itemKey, setItemKey] = useState(0);
  const [sectionOpen, setSectionOpen] = useState(false);
  const [recipeItem, setRecipeItem] = useState<{ id: string; name: string } | null>(null);
  const [toDelete, setToDelete] = useState<MenuItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [renaming, setRenaming] = useState<MenuSection | null>(null);
  const [deletingSection, setDeletingSection] = useState<MenuSection | null>(null);
  // A new key each time a section form opens, so it starts fresh.
  const [sectionFormKey, setSectionFormKey] = useState(0);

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
          setAllSections(d);
          setGroups(c);
        })
        .catch((e) => toast.error(friendlyError(e)))
        .finally(() => setLoading(false)),
    [loadRecipes],
  );

  useEffect(() => {
    load();
  }, [load]);

  const colors = useMemo(() => sectionColors(allSections), [allSections]);
  const sections = useMemo(() => visibleSections(allSections, items), [allSections, items]);

  // Every section's items, A–Z.
  const itemsBySection = useMemo(() => {
    const map: Record<string, MenuItem[]> = {};
    for (const it of items) (map[sectionKeyOf(it, allSections)] ??= []).push(it);
    for (const list of Object.values(map)) list.sort((a, b) => a.name.localeCompare(b.name));
    return map;
  }, [items, allSections]);

  const nameOf = useCallback(
    (slug: string) => allSections.find((s) => s.slug === slug)?.name ?? t("No section"),
    [allSections],
  );

  const open =
    openKey && (openKey === NO_SECTION ? !!itemsBySection[NO_SECTION] : sections.some((s) => s.slug === openKey))
      ? openKey
      : null;

  // Typing looks in the whole menu, in every section.
  const searching = query.trim() !== "";
  const found = useMemo(() => {
    if (!query.trim()) return [];
    return items
      .filter((it) => matchesSearch(query, it.name))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items, query]);

  const goTo = (slug: string | null) => {
    setQuery("");
    router.push(slug ? `/dashboard/menu?section=${encodeURIComponent(slug)}` : "/dashboard/menu");
  };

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
      toast.success(t("{name} deleted", { name: toDelete.name }));
      setToDelete(null);
      await load();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setDeleting(false);
    }
  }

  const card = (it: MenuItem, withSection = false) => {
    const slug = sectionKeyOf(it, allSections);
    return (
      <MenuItemCard
        key={it.id}
        item={it}
        color={colors[slug] ?? NO_SECTION_COLOR}
        sectionName={withSection ? nameOf(slug) : undefined}
        recipe={recipes[it.id]}
        onEdit={() => openEdit(it)}
        onRecipe={() => setRecipeItem({ id: it.id, name: it.name })}
        onDelete={() => setToDelete(it)}
      />
    );
  };

  const addButton = (
    <Button className="h-14 px-7 text-base [&_svg]:size-5" onClick={openNew}>
      <PlusIcon />
      Add to menu
    </Button>
  );

  const openItems = open ? (itemsBySection[open] ?? []) : [];
  const openSection = open ? allSections.find((s) => s.slug === open) : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Menu"
        description={
          loading ? "Loading…" : open ? "Tap an item to change it." : "Tap a section to see and change what is in it."
        }
        action={addButton}
      />

      {(loading || items.length > 0) && (
        <SearchInput
          wrapperClassName="sm:max-w-lg"
          className="h-14 text-lg"
          placeholder="Find an item…"
          aria-label="Find an item"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}

      {loading ? (
        <div className={SECTION_GRID} aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="min-h-[148px] animate-pulse rounded-[1.75rem] bg-card shadow-soft sm:min-h-[168px]" />
          ))}
        </div>
      ) : searching ? (
        found.length > 0 ? (
          <div className={ITEM_GRID}>{found.map((it) => card(it, true))}</div>
        ) : (
          <Empty title="No item found" text="Check the spelling and try again.">
            <Button variant="outline" className="h-12 px-6 text-base" onClick={() => setQuery("")}>
              Clear search
            </Button>
          </Empty>
        )
      ) : open ? (
        <section aria-label={nameOf(open)} className="space-y-5">
          <div
            style={departmentTile(colors[open] ?? NO_SECTION_COLOR) as React.CSSProperties}
            className="relative isolate flex items-center gap-4 overflow-hidden rounded-[1.75rem] p-4 text-white sm:p-5">
            <TileShine />
            <button
              type="button"
              onClick={() => goTo(null)}
              className="inline-flex h-13 shrink-0 items-center gap-2 rounded-full bg-white px-4 text-[15px] sm:px-5 sm:text-base font-bold shadow-md outline-none transition-transform active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-white/60 motion-reduce:transition-none"
              style={{ color: colors[open] ?? NO_SECTION_COLOR }}>
              <ArrowLeftIcon className="size-5" />
              All sections
            </button>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl leading-tight text-white font-bold [overflow-wrap:anywhere] sm:text-2xl">{nameOf(open)}</h2>
              <p className="text-[15px] font-semibold text-white/90">{tn(openItems.length, "{n} menu item", "{n} menu items")}</p>
            </div>
            <SectionPicture name={nameOf(open)} className="hidden size-10 shrink-0 sm:block" />
          </div>
          {openSection?.id && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                className="h-12 px-5 text-base [&_svg]:size-5"
                onClick={() => {
                  setSectionFormKey((k) => k + 1);
                  setRenaming(openSection);
                }}>
                <PencilIcon />
                Change name
              </Button>
              <Button
                variant="outline"
                className="h-12 px-5 text-base text-destructive hover:text-destructive [&_svg]:size-5"
                onClick={() => {
                  setSectionFormKey((k) => k + 1);
                  setDeletingSection(openSection);
                }}>
                <Trash2Icon />
                Delete section
              </Button>
            </div>
          )}
          {openItems.length > 0 ? (
            <div className={ITEM_GRID}>{openItems.map((it) => card(it))}</div>
          ) : (
            <Empty title="Nothing here yet" text="Add the first item of this section.">
              {addButton}
            </Empty>
          )}
        </section>
      ) : (
        <>
          {items.length === 0 && sections.length === 0 && (
            <Empty title="Your menu is empty" text="Add the first thing you sell. It takes a few seconds.">
              {addButton}
            </Empty>
          )}
          <div className={SECTION_GRID}>
            {sections.map((s) => (
              <SectionTile
                key={s.slug}
                name={s.name}
                color={colors[s.slug]}
                count={itemsBySection[s.slug]?.length ?? 0}
                onClick={() => goTo(s.slug)}
              />
            ))}
            {itemsBySection[NO_SECTION] && (
              <SectionTile
                name={t("No section")}
                color={NO_SECTION_COLOR}
                count={itemsBySection[NO_SECTION].length}
                onClick={() => goTo(NO_SECTION)}
              />
            )}
            <button
              type="button"
              onClick={() => setSectionOpen(true)}
              className="flex min-h-[148px] flex-col justify-between gap-4 rounded-[1.75rem] bg-card p-5 text-left shadow-soft outline-none transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-pop active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-ring motion-reduce:transition-none sm:min-h-[168px] sm:p-6">
              <span className="grid size-13 place-items-center rounded-2xl bg-primary/10 text-primary">
                <PlusIcon className="size-7" />
              </span>
              <span className="text-xl leading-tight font-bold text-foreground sm:text-2xl">New section</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1 pt-2">
            <Button variant="ghost" className="h-12 text-base" asChild>
              <Link href="/dashboard/menu/guest">
                <SmartphoneIcon />
                Guest menu &amp; photos
              </Link>
            </Button>
            <Button variant="ghost" className="h-12 text-base" asChild>
              <Link href="/dashboard/menu/bulk-import">
                <UploadIcon />
                Add many
              </Link>
            </Button>
          </div>
        </>
      )}

      <ItemDialog
        key={itemKey}
        open={itemOpen}
        onOpenChange={setItemOpen}
        item={editing}
        defaultSection={open && open !== NO_SECTION ? open : undefined}
        sections={sections}
        allSections={allSections}
        colors={colors}
        items={items}
        groups={groups}
        onSectionAdded={load}
        onSaved={(saved, isNew) => {
          load();
          if (isNew && saved.id) {
            toast(t("Want {name} to use store items?", { name: saved.name }), {
              action: { label: "Add recipe", onClick: () => setRecipeItem(saved) },
            });
          }
        }}
      />

      <SectionDialog
        open={sectionOpen}
        onOpenChange={setSectionOpen}
        sections={allSections}
        onAdded={(s) => {
          load().then(() => goTo(s.slug));
        }}
      />

      <RenameSectionDialog
        key={`rename-${sectionFormKey}`}
        section={renaming}
        sections={allSections}
        onOpenChange={(v) => !v && setRenaming(null)}
        onSaved={load}
      />

      <DeleteSectionDialog
        key={`delete-${sectionFormKey}`}
        section={deletingSection}
        itemCount={deletingSection ? (itemsBySection[deletingSection.slug]?.length ?? 0) : 0}
        sections={sections}
        colors={colors}
        onOpenChange={(v) => !v && setDeletingSection(null)}
        onDeleted={() => {
          setDeletingSection(null);
          goTo(null);
          load();
        }}
      />

      <RecipeDialog
        key={recipeItem?.id ?? "none"}
        menuItem={recipeItem}
        open={!!recipeItem}
        onOpenChange={(v) => !v && setRecipeItem(null)}
        onSaved={loadRecipes}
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
            <Button variant="outline" className="h-13 px-7 text-base" onClick={() => setToDelete(null)}>
              Keep it
            </Button>
            <Button
              className="h-13 bg-destructive px-8 text-base text-white shadow-none hover:bg-destructive/90"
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

/** A calm message where the items would be, with one button. */
function Empty({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-card bg-card/70 px-6 py-14 text-center shadow-soft">
      <span className="breath grid size-20 place-items-center rounded-full bg-[#e4f1fe]">
        <UtensilsIcon className="size-9 text-[#0b72d0]" />
      </span>
      <p className="mt-5 text-xl font-semibold text-foreground">{title}</p>
      <p className="mt-1 mb-6 max-w-sm text-base text-muted-foreground">{text}</p>
      {children}
    </div>
  );
}
