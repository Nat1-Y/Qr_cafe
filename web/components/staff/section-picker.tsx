"use client";

import { useEffect, useMemo, useState } from "react";

import { CheckIcon, Layers, Loader2Icon, type IconType } from "@/components/icons";
import { sectionPicture } from "@/components/menu/menu-theme";
import { placeTones } from "@/components/store/store-theme";
import { tones } from "@/components/layout/sidebar/nav-data";
import { prettyDept, sectionKey } from "@/lib/cashier/queue";
import { friendlyError } from "@/lib/errors";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { Menu } from "@/lib/resources";
import { cn } from "@/lib/utils";

export type SectionChoice = { slug: string; name: string; active: boolean };

/** The menu's sections, loaded fresh each time the form opens. null = still loading. */
export function useMenuSections(enabled = true) {
  const [sections, setSections] = useState<SectionChoice[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let here = true;
    Menu.departments()
      .then((list: Array<{ slug?: string; name?: string; is_active?: boolean }>) => {
        if (!here) return;
        const seen = new Set<string>();
        setSections(
          (Array.isArray(list) ? list : []).flatMap((d) => {
            const slug = sectionKey(d?.slug || d?.name);
            if (!slug || seen.has(slug)) return [];
            seen.add(slug);
            return [{ slug, name: String(d?.name || d?.slug).trim(), active: d?.is_active !== false }];
          }),
        );
      })
      .catch((e) => {
        if (!here) return;
        setSections((old) => old ?? []);
        toast.error(friendlyError(e, "Couldn't load sections. Please try again."));
      });
    return () => {
      here = false;
    };
  }, [enabled]);
  return sections;
}

/**
 * Which sections a cashier takes payment for. `null` = nothing chosen yet,
 * `[]` = all sections. "All sections" has to be tapped, so nobody gets
 * everything by mistake.
 */
export type SectionValue = string[] | null;

/** Big coloured buttons: tap the sections this cashier takes payment for. */
export function SectionPicker({
  sections,
  value,
  onChange,
}: {
  sections: SectionChoice[] | null;
  value: SectionValue;
  onChange: (value: SectionValue) => void;
}) {
  const picked = useMemo(() => value ?? [], [value]);
  // Turned-off and deleted sections only show when this cashier still has them.
  const shown = useMemo(() => {
    const list = (sections ?? []).filter((s) => s.active || picked.includes(s.slug));
    const gone = picked.filter((slug) => !list.some((s) => s.slug === slug));
    return [...list, ...gone.map((slug) => ({ slug, name: prettyDept(slug, {}), active: false }))];
  }, [sections, picked]);
  const colors = useMemo(() => placeTones(shown.map((s) => ({ id: s.slug }))), [shown]);

  if (sections === null) {
    return (
      <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" />
        Loading…
      </div>
    );
  }

  const toggle = (slug: string) => {
    const next = picked.includes(slug) ? picked.filter((x) => x !== slug) : [...picked, slug];
    onChange(next.length > 0 ? next : null);
  };

  const all = value !== null && value.length === 0;

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {shown.map((s) => (
        <Choice
          key={s.slug}
          on={picked.includes(s.slug)}
          icon={sectionPicture(s.name)}
          tone={colors[s.slug]}
          name={s.name}
          onClick={() => toggle(s.slug)}
        />
      ))}
      <Choice
        className="sm:col-span-2"
        on={all}
        icon={Layers}
        tone={tones.sky}
        name={t("All sections")}
        note={t("Main cashier: takes payment for everything")}
        onClick={() => onChange(all ? null : [])}
      />
    </div>
  );
}

export function Choice({
  on,
  icon: Icon,
  tone,
  name,
  note,
  onClick,
  className,
}: {
  on: boolean;
  icon: IconType;
  tone: (typeof tones)[keyof typeof tones];
  name: string;
  note?: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-sm font-semibold outline-none",
        "transition-[background-color,color,box-shadow] duration-200 focus-visible:ring-4 focus-visible:ring-ring",
        on ? cn(tone.bold, "text-white shadow-soft") : cn(tone.tile, tone.ink, "hover:brightness-95"),
        className,
      )}>
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-xl", on ? "bg-white/25" : "bg-white/70")}>
        {on ? <CheckIcon className="size-4" /> : <Icon className="size-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{name}</span>
        {note ? <span className="block text-xs font-medium">{note}</span> : null}
      </span>
    </button>
  );
}
