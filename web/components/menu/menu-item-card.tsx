"use client";

import { t } from "@/lib/i18n";
import { createElement } from "react";
import { ChefHatIcon, PencilIcon, Trash2Icon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { formatETB } from "@/lib/format";
import { categoryPicture, categoryTone, type MenuItem, type RecipeInfo } from "./menu-theme";

/**
 * One dish or drink on the owner's Menu page. Everything you can do to it is
 * on the card itself: Edit, Recipe, Delete. Nothing to scroll sideways.
 */
export function MenuItemCard({
  item,
  sectionName,
  recipe,
  onEdit,
  onRecipe,
  onDelete,
}: {
  item: MenuItem;
  /** Name of the section that makes it (for example "Barista"). */
  sectionName?: string;
  recipe?: RecipeInfo;
  onEdit: () => void;
  onRecipe: () => void;
  onDelete: () => void;
}) {
  const tone = categoryTone(item.category);
  const hasRecipe = !!recipe && recipe.ingredients > 0 && recipe.active;

  return (
    <article
      aria-label={item.name}
      className="group flex flex-col overflow-hidden rounded-card bg-card shadow-soft transition-[transform,box-shadow] duration-300 ease-out motion-safe:hover:-translate-y-0.5 hover:shadow-pop">
      {/* Tap the top to edit — the biggest target on the card. */}
      <button
        type="button"
        onClick={onEdit}
        aria-label={t("Edit {name}", { name: item.name })}
        className="flex flex-1 items-start gap-4 p-5 text-left outline-none focus-visible:ring-4 focus-visible:ring-ring focus-visible:ring-inset">
        <span className={cn("grid size-14 shrink-0 place-items-center rounded-2xl", tone.tile)}>
          <CategoryPicture name={item.category || item.name} className={cn("size-7", tone.ink)} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] leading-snug font-semibold text-foreground [overflow-wrap:anywhere]">
            {item.name}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
            <span className={cn("inline-block size-2 rounded-full", tone.dot)} aria-hidden />
            <span>{item.category || "No category"}</span>
            {sectionName && (
              <>
                <span aria-hidden>·</span>
                <span>{sectionName}</span>
              </>
            )}
          </span>
          <span className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xl font-semibold text-foreground tabular-nums">
              {item.price != null && item.price !== "" ? formatETB(item.price) : "No price"}
            </span>
            {hasRecipe ? (
              <span className="inline-flex h-7 items-center rounded-full bg-[#e1f6ee] px-3 text-xs font-semibold text-[#17855c]">
                Uses store items
              </span>
            ) : (
              <span className="inline-flex h-7 items-center rounded-full bg-muted px-3 text-xs font-medium text-muted-foreground">
                No recipe
              </span>
            )}
          </span>
        </span>
      </button>

      <footer className="grid grid-cols-3 gap-1 bg-muted/40 p-2">
        <CardAction onClick={onEdit} label="Edit">
          <PencilIcon />
        </CardAction>
        <CardAction onClick={onRecipe} label="Recipe">
          <ChefHatIcon />
        </CardAction>
        <CardAction onClick={onDelete} label="Delete" danger>
          <Trash2Icon />
        </CardAction>
      </footer>
    </article>
  );
}

function CardAction({
  onClick,
  label,
  danger,
  children,
}: {
  onClick: () => void;
  label: string;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold outline-none",
        "transition-colors focus-visible:ring-4 focus-visible:ring-ring [&_svg]:size-[18px]",
        danger
          ? "text-destructive hover:bg-destructive/10"
          : "text-foreground hover:bg-primary/[0.07] hover:text-primary",
      )}>
      {children}
      {label}
    </button>
  );
}

/** Grey card shapes while the menu loads. */
export function MenuItemCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-card bg-card shadow-soft" aria-hidden>
      <div className="flex gap-4 p-5">
        <div className="size-14 animate-pulse rounded-2xl bg-muted" />
        <div className="flex-1 space-y-2.5 pt-1">
          <div className="h-4 w-2/3 animate-pulse rounded-full bg-muted" />
          <div className="h-3 w-1/3 animate-pulse rounded-full bg-muted" />
          <div className="h-5 w-1/4 animate-pulse rounded-full bg-muted" />
        </div>
      </div>
      <div className="h-[60px] bg-muted/40" />
    </div>
  );
}

/** The little picture for a category, drawn at the size given. */
export function CategoryPicture({ name, className }: { name: string | null | undefined; className?: string }) {
  return createElement(categoryPicture(name), { className });
}
