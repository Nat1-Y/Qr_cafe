"use client";

import { t } from "@/lib/i18n";
import { PencilIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { formatETB } from "@/lib/format";
import { departmentTile } from "@/lib/ordering/department-colors";
import { BOLD_TILE, TileShine } from "./section-tile";
import type { MenuItem } from "./menu-theme";

/**
 * One dish or drink on the owner's Menu page, like the waiter's tile: the
 * section's colour, the whole name, the price. Tap it anywhere to change it.
 */
export function MenuItemCard({
  item,
  color,
  sectionName,
  onEdit,
}: {
  item: MenuItem;
  color: string;
  /** Shown in search results, where items of many sections are mixed. */
  sectionName?: string;
  onEdit: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={t("Edit {name}", { name: item.name })}
      style={departmentTile(color) as React.CSSProperties}
      className={cn(BOLD_TILE, "flex min-h-[132px] flex-col justify-between gap-3 rounded-[1.5rem] p-4")}>
      <TileShine />
      <span>
        <span
          data-no-translate
          className="block text-[17px] leading-snug font-bold [overflow-wrap:anywhere] [text-shadow:0_1px_2px_rgb(0_0_0/18%)]">
          {item.name}
        </span>
        {sectionName && <span className="mt-0.5 block text-sm font-semibold text-white/85">{sectionName}</span>}
      </span>
      <span className="flex items-end justify-between gap-2">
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
  );
}
