"use client";

import { createElement } from "react";
import { tn } from "@/lib/i18n";
import { CheckIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { departmentTile } from "@/lib/ordering/department-colors";
import { sectionPicture } from "./menu-theme";

/** The little picture for a section, drawn at the size given. */
export function SectionPicture({ name, className }: { name: string; className?: string }) {
  return createElement(sectionPicture(name), { className });
}

/** A soft light in the top corner of a bold tile, for a little shine. */
export const TileShine = () => (
  <span aria-hidden className="pointer-events-none absolute -top-12 -right-12 -z-10 size-32 rounded-full bg-white/20 blur-2xl" />
);

export const BOLD_TILE =
  "group relative isolate overflow-hidden text-left text-white outline-none select-none [touch-action:manipulation] transition-[box-shadow,transform,filter] duration-200 hover:-translate-y-0.5 hover:brightness-105 active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100";

/** Menu page: one big section. Tap it to see what is in it. */
export function SectionTile({
  name,
  color,
  count,
  onClick,
}: {
  name: string;
  color: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={departmentTile(color) as React.CSSProperties}
      className={cn(BOLD_TILE, "flex min-h-[148px] flex-col justify-between gap-4 rounded-[1.75rem] p-5 sm:min-h-[168px] sm:p-6")}>
      <TileShine />
      <span className="grid size-13 place-items-center rounded-2xl bg-white/95 shadow-md" style={{ color }}>
        <SectionPicture name={name} className="size-7" />
      </span>
      <span>
        <span className="block text-lg leading-tight font-bold [overflow-wrap:anywhere] [text-shadow:0_1px_2px_rgb(0_0_0/18%)] sm:text-2xl">
          {name}
        </span>
        <span className="mt-1 block text-[15px] font-semibold text-white/90">{tn(count, "{n} menu item", "{n} menu items")}</span>
      </span>
    </button>
  );
}

/** Item form: pick one section. The picked one has a tick and a ring. */
export function SectionChoice({
  name,
  color,
  chosen,
  onClick,
}: {
  name: string;
  color: string;
  chosen: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={chosen}
      style={departmentTile(color, chosen) as React.CSSProperties}
      className={cn(BOLD_TILE, "flex min-h-16 items-center gap-2.5 rounded-2xl px-3.5 py-3")}>
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/95" style={{ color }}>
        {chosen ? <CheckIcon className="size-5" /> : <SectionPicture name={name} className="size-[18px]" />}
      </span>
      <span className="min-w-0 text-[15px] leading-tight font-bold [overflow-wrap:anywhere]">{name}</span>
    </button>
  );
}
