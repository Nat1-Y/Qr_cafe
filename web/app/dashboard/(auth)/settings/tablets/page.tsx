"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import {
  CheckIcon,
  ChefHatIcon,
  ExternalLinkIcon,
  Loader2,
  MonitorSmartphoneIcon,
  PlusIcon,
  QrCodeIcon,
  SaveIcon,
  Trash2Icon,
  UserIcon,
} from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Choice } from "@/components/staff/section-picker";
import { sectionPicture } from "@/components/menu/menu-theme";
import { tones } from "@/components/layout/sidebar/nav-data";
import { prettyDept, sectionKey } from "@/lib/cashier/queue";
import { Menu } from "@/lib/resources";
import { NO_SECTION, sectionColors, sectionKeyOf, visibleSections, type MenuSection } from "@/lib/menu-sections";
import { friendlyError } from "@/lib/errors";
import { roleLabel } from "@/lib/auth";
import { HIDE_AFTER_CHOICES, Screens, type Screen, type ScreenMode, type ScreenPerson } from "@/lib/screens";
import { cn } from "@/lib/utils";

type Draft = Omit<Screen, "id"> & { id?: string; key: string };

let nextKey = 0;
const newKey = () => `new-${++nextKey}`;

// Owner: Settings → Order tablets. Like printer sections, but a tablet: a name,
// the menu sections it shows, and the kitchen/bar people who use it. Only when
// the platform admin turned tablets on for this business.
export default function TabletsSettingsPage() {
  const [mode, setMode] = useState<ScreenMode | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [staff, setStaff] = useState<ScreenPerson[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const sections = useMenuPageSections(mode === "tablet");

  const load = useCallback(async () => {
    try {
      const data = await Screens.setup();
      setMode(data.mode);
      setStaff(data.staff);
      setDrafts(data.screens.map((s) => ({ ...s, key: s.id })));
      setDirty(false);
    } catch (e) {
      toast.error(friendlyError(e));
      setMode((m) => m ?? "printer");
    }
  }, []);

  useEffect(() => {
    const kick = setTimeout(load, 0);
    return () => clearTimeout(kick);
  }, [load]);

  const change = (key: string, patch: Partial<Draft>) => {
    setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...patch } : d)));
    setDirty(true);
  };

  const add = () => {
    const used = new Set(drafts.flatMap((d) => d.sections.map((x) => menuSlugOf(x, sections))));
    const free = (sections ?? []).filter((s) => !used.has(s.slug));
    setDrafts((list) => [
      ...list,
      { key: newKey(), name: free[0]?.name ?? t("Tablet {n}", { n: list.length + 1 }), sections: free[0] ? [free[0].slug] : [], people: [] },
    ]);
    setDirty(true);
  };

  async function save() {
    setSaving(true);
    try {
      const saved = await Screens.save(
        drafts.map(({ id, name, sections, people, hide_after }) => ({ id, name, sections, people, hide_after: hide_after ?? 0 })),
      );
      setDrafts(saved.map((s) => ({ ...s, key: s.id })));
      setDirty(false);
      toast.success("Saved. The tablets change at once.");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  // Which tablet each section / person is already on (one person, one tablet).
  const sectionOwner = useMemo(() => {
    const m = new Map<string, string>();
    drafts.forEach((d) => d.sections.forEach((s) => m.set(menuSlugOf(s, sections), d.key)));
    return m;
  }, [drafts]);
  const personOwner = useMemo(() => {
    const m = new Map<string, string>();
    drafts.forEach((d) => d.people.forEach((p) => m.set(p, d.key)));
    return m;
  }, [drafts]);
  const uncovered = (sections ?? []).filter((s) => !sectionOwner.has(s.slug));

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-24">
      <PageHeader
        title="Order tablets"
        description="Orders show on a tablet in the kitchen or bar instead of a printed ticket."
        action={
          mode === "tablet" ? (
            <Button asChild variant="secondary">
              <Link href="/kitchen" target="_blank">
                <ExternalLinkIcon /> Open tablet screen
              </Link>
            </Button>
          ) : undefined
        }
      />

      {mode === null ? (
        <Skeleton className="h-40 rounded-card" />
      ) : mode !== "tablet" ? (
        <div className="space-y-3 rounded-card bg-card p-6 text-center shadow-sm">
          <MonitorSmartphoneIcon className="mx-auto size-12 text-primary" />
          <p className="text-lg font-semibold">This business uses printers</p>
          <p className="text-muted-foreground">
            To get orders on a tablet instead, ask the platform admin to turn on tablets for your business.
          </p>
        </div>
      ) : (
        <>
          <ol className="grid gap-2 rounded-card bg-primary/5 p-4 text-sm sm:grid-cols-3">
            <li>
              <span className="font-bold text-primary">1.</span> Make a tablet for each kitchen or bar and pick its menu sections.
            </li>
            <li>
              <span className="font-bold text-primary">2.</span> Pick the Tablet staff who use it.
            </li>
            <li>
              <span className="font-bold text-primary">3.</span> On the tablet, scan the person&apos;s sign-in QR (Staff → person) and type the PIN.
            </li>
          </ol>

          {drafts.length === 0 ? (
            <p className="rounded-card bg-card px-4 py-10 text-center text-muted-foreground">No tablets yet. Add the first one.</p>
          ) : null}

          <ul className="space-y-5">
            {drafts.map((d) => {
              const people = staff.filter((p) => p.active || d.people.includes(p.id));
              return (
                <li key={d.key} className="space-y-4 rounded-card bg-card p-5 shadow-sm">
                  <div className="flex items-center gap-3">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                      <ChefHatIcon className="size-6" />
                    </span>
                    <Input
                      value={d.name}
                      maxLength={40}
                      onChange={(e) => change(d.key, { name: e.target.value })}
                      aria-label="Tablet name"
                      placeholder="Kitchen, Bar 1…"
                      className="h-11 flex-1 text-lg font-semibold"
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remove this tablet"
                      onClick={() => {
                        if (!window.confirm(t("Remove the tablet “{name}”?", { name: d.name }))) return;
                        setDrafts((list) => list.filter((x) => x.key !== d.key));
                        setDirty(true);
                      }}>
                      <Trash2Icon className="text-destructive" />
                    </Button>
                  </div>

                  <div className="space-y-2">
                    <p className="text-sm font-semibold">Menu sections on this tablet</p>
                    {sections === null ? (
                      <Loader2 className="size-5 animate-spin text-muted-foreground" />
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {[
                          ...sections,
                          // A section saved here that is no longer on the menu: shown so it can be taken off.
                          ...d.sections
                            .filter((x) => !sections.some((s) => s.slug === menuSlugOf(x, sections)))
                            .map((x) => ({ slug: x, name: prettyDept(x, {}), color: "#64748b", items: 0 })),
                        ].map((s) => {
                          const other = sectionOwner.get(s.slug);
                          const elsewhere = other && other !== d.key ? drafts.find((x) => x.key === other)?.name : null;
                          const on = d.sections.some((x) => menuSlugOf(x, sections) === s.slug);
                          return (
                            <SectionTile
                              key={s.slug}
                              on={on}
                              color={s.color}
                              name={s.name}
                              note={
                                elsewhere
                                  ? t("Also on {name}", { name: elsewhere })
                                  : t("{n} items", { n: s.items })
                              }
                              onClick={() =>
                                change(d.key, {
                                  sections: on
                                    ? d.sections.filter((x) => menuSlugOf(x, sections) !== s.slug)
                                    : [...d.sections, s.slug],
                                })
                              }
                            />
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <p className="text-sm font-semibold">How long a new order stays on the tablet</p>
                    <div className="flex flex-wrap gap-2">
                      {HIDE_AFTER_CHOICES.map((sec) => {
                        const on = (d.hide_after ?? 0) === sec;
                        return (
                          <button
                            key={sec}
                            type="button"
                            aria-pressed={on}
                            onClick={() => change(d.key, { hide_after: sec })}
                            className={cn(
                              "h-11 rounded-2xl px-4 text-base font-semibold transition-colors",
                              on ? "bg-primary text-primary-foreground" : "bg-muted/60 hover:bg-muted",
                            )}>
                            {sec === 0
                              ? t("Always (until Ready)")
                              : sec < 60
                                ? t("{n} seconds", { n: sec })
                                : t("{n} min", { n: sec / 60 })}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {(d.hide_after ?? 0) === 0
                        ? "Orders stay on the tablet until they are marked Ready."
                        : t("A new order shows for {time}, then it goes away and the tablet is empty again.", {
                            time:
                              (d.hide_after ?? 0) < 60
                                ? t("{n} seconds", { n: d.hide_after ?? 0 })
                                : t("{n} min", { n: (d.hide_after ?? 0) / 60 }),
                          })}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <p className="text-sm font-semibold">Who uses this tablet</p>
                    {people.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        No Tablet staff yet. Add a person with the role Tablet.{" "}
                        <Link href="/dashboard/staff" className="font-semibold text-primary">
                          Add them in Staff
                        </Link>
                        .
                      </p>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {people.map((p) => {
                          const other = personOwner.get(p.id);
                          const elsewhere = other && other !== d.key ? drafts.find((x) => x.key === other)?.name : null;
                          const on = d.people.includes(p.id);
                          return (
                            <Choice
                              key={p.id}
                              on={on}
                              icon={UserIcon}
                              tone={tones.lilac}
                              name={p.name}
                              note={elsewhere ? t("Now on {name}: tap to move here", { name: elsewhere }) : roleLabel(p.role)}
                              onClick={() => {
                                setDirty(true);
                                setDrafts((list) =>
                                  list.map((x) =>
                                    x.key === d.key
                                      ? { ...x, people: on ? x.people.filter((id) => id !== p.id) : [...x.people, p.id] }
                                      : // One person, one tablet: take them off the other one.
                                        { ...x, people: on ? x.people : x.people.filter((id) => id !== p.id) },
                                  ),
                                );
                              }}
                            />
                          );
                        })}
                      </div>
                    )}
                    {d.people.length > 0 ? (
                      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                        <QrCodeIcon className="size-4" />
                        Sign-in QR: Staff → the person → Sign-in QR.
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>

          {uncovered.length > 0 && drafts.length > 0 ? (
            <p className="rounded-card bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {t("These sections are on no tablet, so they still print: {names}", {
                names: uncovered.map((s) => s.name).join(", "),
              })}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={add} disabled={drafts.length >= 20}>
              <PlusIcon /> Add a tablet
            </Button>
          </div>

          {/* Save stays in reach while there are changes. */}
          {dirty ? (
            <div className="fixed inset-x-0 bottom-0 z-30 flex justify-center bg-background/90 p-3 backdrop-blur">
              <Button size="lg" className="w-full max-w-md" onClick={save} disabled={saving}>
                {saving ? <Loader2 className="animate-spin" /> : <SaveIcon />}
                Save tablets
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

// ── The Menu page's own sections ──────────────────────────────────────────────

type TabletSection = { slug: string; name: string; color: string; items: number };

/**
 * Exactly the sections of the owner's Menu page: the same ones (in use, or old
 * ones that still have items), the same names, order and waiter colours.
 * `slug` is the section's key as the server keeps it.
 */
function useMenuPageSections(enabled: boolean): TabletSection[] | null {
  const [sections, setSections] = useState<TabletSection[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let here = true;
    Promise.all([Menu.items(), Menu.departments()])
      .then(([items, all]: [any[], MenuSection[]]) => {
        if (!here) return;
        const list = Array.isArray(all) ? all : [];
        const menu = Array.isArray(items) ? items : [];
        const colors = sectionColors(list, menu);
        const count: Record<string, number> = {};
        for (const it of menu) {
          const k = sectionKeyOf(it, list);
          if (k !== NO_SECTION) count[k] = (count[k] ?? 0) + 1;
        }
        setSections(
          visibleSections(list, menu).map((s) => ({
            slug: sectionKey(s.slug),
            name: String(s.name || s.slug).trim(),
            color: colors[s.slug] ?? "#0b72d0",
            items: count[s.slug] ?? 0,
          })),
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

const loose = (v: unknown) =>
  String(v ?? "").trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/(^-|-$)/g, "");

/** The Menu page section a saved tablet section is (saved by slug or by name). */
function menuSlugOf(saved: string, sections: TabletSection[] | null): string {
  const k = loose(saved);
  return (sections ?? []).find((s) => loose(s.slug) === k || loose(s.name) === k)?.slug ?? saved;
}

/** One section, in its waiter colour (the same as on the Menu page). */
function SectionTile({
  on,
  color,
  name,
  note,
  onClick,
}: {
  on: boolean;
  color: string;
  name: string;
  note?: string;
  onClick: () => void;
}) {
  const Icon = sectionPicture(name);
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      style={on ? { backgroundColor: color } : { backgroundColor: `${color}1f`, color }}
      className={cn(
        "flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-sm font-semibold outline-none",
        "transition-[background-color,color,box-shadow] duration-200 focus-visible:ring-4 focus-visible:ring-ring",
        on ? "text-white shadow-soft" : "hover:brightness-95",
      )}>
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-xl", on ? "bg-white/25" : "bg-white/70")}>
        {on ? <CheckIcon className="size-4" /> : <Icon className="size-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{name}</span>
        {note ? <span className="block text-xs font-medium opacity-90">{note}</span> : null}
      </span>
    </button>
  );
}
