"use client";

import { t } from "@/lib/i18n";
import { CheckIcon, ChefHatIcon, PencilIcon, Trash2Icon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { formatETB } from "@/lib/format";
import { departmentTile } from "@/lib/ordering/department-colors";
import { TileShine } from "./section-tile";
import type { MenuItem, RecipeInfo } from "./menu-theme";

const ACTION =
  "relative flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl bg-white/95 text-[13px] leading-none font-bold outline-none transition-[background-color,transform] hover:bg-white active:scale-[0.96] focus-visible:ring-4 focus-visible:ring-white/60 motion-reduce:transition-none motion-reduce:active:scale-100 [touch-action:manipulation]";

/**
 * One dish or drink on the owner's Menu page, like the waiter's tile: the
 * section's colour, the whole name, the price. Tap the top to change it;
 * Recipe and Delete are right on the card.
 */
export function MenuItemCard({
  item,
  color,
  sectionName,
  recipe,
  onEdit,
  onRecipe,
  onDelete,
}: {
  item: MenuItem;
  color: string;
  /** Shown in search results, where items of many sections are mixed. */
  sectionName?: string;
  recipe?: RecipeInfo;
  onEdit: () => void;
  onRecipe: () => void;
  onDelete: () => void;
}) {
  const hasRecipe = !!recipe && recipe.ingredients > 0 && recipe.active;
  return (
    <article
      aria-label={item.name}
      style={departmentTile(color) as React.CSSProperties}
      className="relative isolate flex flex-col overflow-hidden rounded-[1.5rem] text-white">
      <TileShine />
      <button
        type="button"
        onClick={onEdit}
        aria-label={t("Edit {name}", { name: item.name })}
        className="group flex min-h-[120px] flex-1 flex-col justify-between gap-3 rounded-[1.5rem] p-4 pb-3 text-left outline-none select-none [touch-action:manipulation] focus-visible:ring-4 focus-visible:ring-white/60 focus-visible:ring-inset">
        <span>
          <span
            data-no-translate
            className="block text-[17px] leading-snug font-bold [overflow-wrap:anywhere] [text-shadow:0_1px_2px_rgb(0_0_0/18%)]">
            {item.name}
          </span>
          {sectionName && <span className="mt-0.5 block text-sm font-semibold text-white/85">{sectionName}</span>}
        </span>
        <span className="flex w-full items-end justify-between gap-2">
          <span className="min-w-0 text-lg font-extrabold tracking-tight tabular-nums [text-shadow:0_1px_2px_rgb(0_0_0/18%)]">
            {item.price != null && item.price !== "" ? formatETB(item.price) : "No price"}
          </span>
          <span
            aria-hidden
            className="grid size-11 shrink-0 place-items-center rounded-full bg-white/95 shadow-md transition-transform duration-200 group-hover:scale-110 motion-reduce:group-hover:scale-100"
            style={{ color }}>
            <PencilIcon className="size-5" />
          </span>
        </span>
      </button>
      <div className="grid grid-cols-2 gap-2 px-3 pb-3">
        <button
          type="button"
          onClick={onRecipe}
          title={hasRecipe ? "Uses store items" : "No recipe"}
          style={{ color }}
          className={cn(ACTION)}>
          <ChefHatIcon className="size-5" />
          Recipe
          {/* A tick when the item already has a recipe. */}
          {hasRecipe && (
            <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-[#17855c] text-white">
              <CheckIcon className="size-3" />
              <span className="sr-only">Uses store items</span>
            </span>
          )}
        </button>
        <button type="button" onClick={onDelete} className={cn(ACTION, "text-destructive")}>
          <Trash2Icon className="size-5" />
          Delete
        </button>
      </div>
    </article>
  );
}
