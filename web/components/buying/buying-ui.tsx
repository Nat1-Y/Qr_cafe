"use client";
import { t } from "@/lib/i18n";
import { tn } from "@/lib/i18n";
/* eslint-disable react-hooks/set-state-in-effect -- forms reset when a dialog opens; lists reload when a filter changes */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import {
  ArrowLeftIcon,
  CheckCircle2Icon,
  CheckIcon,
  Loader2,
  MinusIcon,
  PlusIcon,
  SparklesIcon,
  Trash2Icon,
  Undo2Icon,
  XCircleIcon,
  type IconType,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input, SearchInput } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import { Buying } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { eventTone, eventWord, toneOf, type StatusLook } from "./buying-theme";
import type { BuyEvent, BuyingMe, Line, PickItem } from "./buying-types";

// ── loading "me" once per page ───────────────────────────────────────────

export function useBuyingMe(reloadKey = 0) {
  const [me, setMe] = useState<BuyingMe | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    Buying.me()
      .then((m: BuyingMe) => live && (setMe(m), setFailed(false)))
      .catch((e) => {
        if (!live) return;
        setFailed(true);
        toast.error(friendlyError(e, "Couldn't load Buying. Please try again."));
      });
    return () => {
      live = false;
    };
  }, [reloadKey]);
  return { me, failed };
}

// ── small helpers ────────────────────────────────────────────────────────

export const qtyText = (n: number) =>
  Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 3 });

export function dayText(iso: string | null | undefined) {
  if (!iso) return "";
  const d = iso.length === 10 ? new Date(iso + "T12:00:00") : new Date(iso);
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

export function timeText(iso: string) {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// The English words are keys in the Amharic word list: "{n} item" / "{n} items".
export const plural = (n: number, one: string, many = one + "s") => tn(n, `{n} ${one}`, `{n} ${many}`);

let keySeed = 0;
export const newKey = () => `l${Date.now().toString(36)}${(keySeed++).toString(36)}`;

// ── page bits ────────────────────────────────────────────────────────────

export function BackToBuying({ href = "/dashboard/buying", label = "Buying" }: { href?: string; label?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-primary">
      <ArrowLeftIcon className="size-4" /> {label}
    </Link>
  );
}

export function StatusPill({ look, className }: { look?: StatusLook; className?: string }) {
  if (!look) return null;
  return (
    <span className={cn("inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap", look.pill, className)}>
      <span className={cn("size-1.5 rounded-full", look.dot)} />
      {look.label}
    </span>
  );
}

export function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label} {hint && <span className="font-normal text-muted-foreground">({hint})</span>}
      </label>
      {children}
    </div>
  );
}

export function MoneyInput({ id, value, onChange, autoFocus, big }: { id: string; value: string; onChange: (v: string) => void; autoFocus?: boolean; big?: boolean }) {
  return (
    <div className="relative">
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        step="0.01"
        autoFocus={autoFocus}
        placeholder="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("pr-14 font-semibold tabular-nums", big ? "h-12 text-xl" : "h-10")}
      />
      <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-sm font-medium text-muted-foreground">ETB</span>
    </div>
  );
}

/** − 2 + with a box in the middle. */
export function QtyStepper({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const step = (d: number) => onChange(Math.max(0, Math.round((value + d) * 1000) / 1000));
  return (
    <div className="inline-flex items-center gap-1 rounded-full bg-muted/70 p-1">
      <button
        type="button"
        aria-label={`Less ${label}`}
        onClick={() => step(-1)}
        disabled={value <= 1}
        className="grid size-8 place-items-center rounded-full bg-card shadow-soft transition-transform active:scale-95 disabled:opacity-40">
        <MinusIcon className="size-4" />
      </button>
      <input
        aria-label={`How many ${label}`}
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n > 0) onChange(Math.round(n * 1000) / 1000);
        }}
        onBlur={() => setText(String(value))}
        className="h-8 w-16 bg-transparent text-center text-base font-semibold tabular-nums outline-none"
      />
      <button
        type="button"
        aria-label={`More ${label}`}
        onClick={() => step(1)}
        className="grid size-8 place-items-center rounded-full bg-card shadow-soft transition-transform active:scale-95">
        <PlusIcon className="size-4" />
      </button>
    </div>
  );
}

export function Letter({ text, tone, className }: { text: string; tone: Tone; className?: string }) {
  return (
    <span aria-hidden className={cn("grid size-11 shrink-0 place-items-center rounded-2xl text-lg font-semibold text-white uppercase", tone.bold, className)}>
      {text.trim().charAt(0) || "?"}
    </span>
  );
}

export function EmptyCard({ icon: Icon = CheckCircle2Icon, title, text, tone = tones.mint, action }: { icon?: IconType; title: string; text?: string; tone?: Tone; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-14 text-center shadow-soft">
      <span className={cn("grid size-14 place-items-center rounded-full", tone.tile, tone.ink)}>
        <Icon className="size-7" />
      </span>
      <p className="text-lg font-semibold">{title}</p>
      {text && <p className="max-w-sm text-sm text-muted-foreground">{text}</p>}
      {action}
    </div>
  );
}

export function LoadingCards({ n = 3, className = "h-28" }: { n?: number; className?: string }) {
  return (
    <div className="space-y-3">
      {[...Array(n)].map((_, i) => (
        <Skeleton key={i} className={cn("rounded-card", className)} />
      ))}
    </div>
  );
}

// ── choose by colourful cards (instead of a dropdown) ─────────────────────

export type Choice<T extends string> = { value: T; label: string; sub?: string; icon?: IconType; tone?: Tone };

export function ChoiceCards<T extends string>({
  options,
  value,
  onChange,
  columns = "sm:grid-cols-3",
  ariaLabel,
}: {
  options: Choice<T>[];
  value: T | null;
  onChange: (v: T) => void;
  columns?: string;
  ariaLabel: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cn("grid grid-cols-2 gap-2.5", columns)}>
      {options.map((o) => {
        const on = value === o.value;
        const tone = o.tone ?? toneOf(o.value);
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative flex min-h-16 items-center gap-3 rounded-2xl p-3 text-left outline-none transition-all duration-200 focus-visible:ring-4 focus-visible:ring-ring",
              on ? cn(tone.bold, "text-white shadow-pop") : cn(tone.tile, "hover:brightness-[0.97]"),
            )}>
            {Icon ? (
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", on ? "bg-white/20" : cn("bg-white/70", tone.ink))}>
                <Icon className="size-5" />
              </span>
            ) : (
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl font-semibold uppercase", on ? "bg-white/20" : cn("bg-white/70", tone.ink))}>
                {o.label.charAt(0)}
              </span>
            )}
            <span className="min-w-0">
              <span className={cn("block truncate text-sm font-semibold", !on && "text-foreground")}>{o.label}</span>
              {o.sub && <span className={cn("block truncate text-xs", on ? "text-white/85" : "text-muted-foreground")}>{o.sub}</span>}
            </span>
            {on && <CheckIcon className="absolute top-2 right-2 size-4" />}
          </button>
        );
      })}
    </div>
  );
}

// ── the history of a document ────────────────────────────────────────────

export function Timeline({ events }: { events: BuyEvent[] }) {
  if (!events.length) return null;
  return (
    <ol className="relative space-y-4 pl-1">
      {events.map((e, i) => {
        const tone = eventTone(e.action);
        const loud = e.action === "sent_back" || e.action === "rejected";
        return (
          <li key={e.id} className="relative flex gap-3">
            {i < events.length - 1 && <span aria-hidden className="absolute top-8 bottom-[-18px] left-[13px] w-0.5 rounded-full bg-muted" />}
            <span className={cn("relative z-10 mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-white", tone.bold)}>
              <span className="size-2 rounded-full bg-white" />
            </span>
            <div className="min-w-0 flex-1 pb-0.5">
              <p className="text-sm">
                <span className="font-semibold">{eventWord(e.action)}</span>
                {e.by && <span className="text-muted-foreground"> · {e.by}</span>}
              </p>
              <p className="text-xs text-muted-foreground">{timeText(e.at)}</p>
              {e.note && (
                <p className={cn("mt-1.5 rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-line", loud ? cn(tone.tile, "font-medium text-foreground") : "bg-muted/60")}>
                  {e.note}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The latest "send back" / "reject" note, shown big at the top. */
export function DecisionNote({ status, note, by, tone }: { status: string; note: string | null; by: string | null; tone?: Tone }) {
  if (!note || (status !== "sent_back" && status !== "rejected")) return null;
  const t = tone ?? (status === "rejected" ? tones.rose : tones.peach);
  return (
    <div className={cn("flex gap-3 rounded-card p-5", t.tile)}>
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-2xl text-white", t.bold)}>
        {status === "rejected" ? <XCircleIcon className="size-5" /> : <Undo2Icon className="size-5" />}
      </span>
      <div className="min-w-0">
        <p className={cn("text-sm font-semibold", t.ink)}>
          {status === "rejected" ? "Rejected" : "Sent back to fix"}
          {by ? ` by ${by}` : ""}
        </p>
        <p className="mt-0.5 text-base whitespace-pre-line text-foreground">{note}</p>
      </div>
    </div>
  );
}

// ── Approve · Send back · Reject ─────────────────────────────────────────

type Decision = "approve" | "send_back" | "reject";

const DECISIONS: { value: Decision; label: string; sub: string; icon: IconType; tone: Tone }[] = [
  { value: "approve", label: "Approve", sub: "Yes, go ahead", icon: CheckCircle2Icon, tone: tones.mint },
  { value: "send_back", label: "Send back", sub: "Fix it and send again", icon: Undo2Icon, tone: tones.sun },
  { value: "reject", label: "Reject", sub: "No. This is the end", icon: XCircleIcon, tone: tones.rose },
];

export function DecideDialog({
  open,
  title,
  description,
  startWith = null,
  onClose,
  onDecide,
}: {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  startWith?: Decision | null;
  onClose: () => void;
  onDecide: (decision: Decision, note: string) => Promise<void>;
}) {
  const [decision, setDecision] = useState<Decision | null>(startWith);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setDecision(startWith);
      setNote("");
    }
  }, [open, startWith]);

  const needsNote = decision === "send_back" || decision === "reject";
  const ready = decision && (!needsNote || note.trim());

  async function save() {
    if (!decision || !ready) return;
    setBusy(true);
    try {
      await onDecide(decision, note.trim());
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-2.5 sm:grid-cols-3">
          {DECISIONS.map((d) => {
            const on = decision === d.value;
            return (
              <button
                key={d.value}
                type="button"
                onClick={() => setDecision(d.value)}
                aria-pressed={on}
                className={cn(
                  "flex flex-col items-center gap-2 rounded-2xl p-4 text-center outline-none transition-all duration-200 focus-visible:ring-4 focus-visible:ring-ring",
                  on ? cn(d.tone.bold, "text-white shadow-pop motion-safe:-translate-y-0.5") : cn(d.tone.tile, "hover:brightness-[0.97]"),
                )}>
                <d.icon className={cn("size-8", !on && d.tone.ink)} />
                <span className={cn("text-base font-semibold", !on && "text-foreground")}>{d.label}</span>
                <span className={cn("text-xs", on ? "text-white/85" : "text-muted-foreground")}>{d.sub}</span>
              </button>
            );
          })}
        </div>
        {decision && (
          <Field
            label={decision === "approve" ? "Note" : decision === "send_back" ? "What should they fix?" : "Why are you rejecting it?"}
            hint={decision === "approve" ? "you can skip this" : undefined}
            htmlFor="decide-note">
            <Textarea
              id="decide-note"
              autoFocus={needsNote}
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={decision === "send_back" ? "Example: Ask for 2 sacks, not 5." : decision === "reject" ? "Example: We have enough until next month." : ""}
            />
          </Field>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!ready || busy}>
            {busy && <Loader2 className="animate-spin" />}
            {decision === "send_back" ? "Send back" : decision === "reject" ? "Reject" : "Approve"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── pick items (colourful cards, search, running low) ────────────────────

function unitChoices(item: PickItem | undefined) {
  if (!item) return [];
  const base = item.base_unit || item.unit || "piece";
  const big = item.pieces_per_unit > 1 && item.unit && item.unit !== base ? item.unit : null;
  return big ? [{ unit: big, pieces: item.pieces_per_unit }, { unit: base, pieces: 1 }] : [{ unit: base, pieces: 1 }];
}

export function lineFromItem(item: PickItem, quantity = 1, withPrice = false): Line {
  const [first] = unitChoices(item);
  return {
    key: newKey(),
    inventory_item_id: item.id,
    name: item.name,
    quantity,
    unit: first.unit,
    pieces_per_unit: first.pieces,
    ...(withPrice ? { unit_price: item.last_price && item.last_price_unit === first.unit ? item.last_price : 0 } : {}),
  };
}

export function ItemPicker({
  items,
  lines,
  onChange,
  withPrice = false,
}: {
  items: PickItem[] | null;
  lines: Line[];
  onChange: (lines: Line[]) => void;
  withPrice?: boolean;
}) {
  const [find, setFind] = useState("");
  const [freeName, setFreeName] = useState("");
  const [freeUnit, setFreeUnit] = useState("");
  const [addingFree, setAddingFree] = useState(false);
  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items]);
  const chosen = new Set(lines.map((l) => l.inventory_item_id).filter(Boolean));

  const shown = useMemo(() => {
    const t = find.trim().toLowerCase();
    const list = (items ?? []).filter((i) => !t || i.name.toLowerCase().includes(t));
    // Running low first, then by name.
    return list
      .sort((a, b) => Number(isLow(b)) - Number(isLow(a)) || a.name.localeCompare(b.name))
      .slice(0, t ? 40 : 24);
  }, [items, find]);

  const add = (item: PickItem) => {
    if (chosen.has(item.id)) {
      onChange(lines.map((l) => (l.inventory_item_id === item.id ? { ...l, quantity: l.quantity + 1 } : l)));
    } else {
      onChange([...lines, lineFromItem(item, 1, withPrice)]);
    }
  };
  const set = (key: string, patch: Partial<Line>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <div className="space-y-5">
      {/* What is on the list */}
      {lines.length > 0 && (
        <ul className="space-y-2.5">
          {lines.map((l) => {
            const item = l.inventory_item_id ? byId.get(l.inventory_item_id) : undefined;
            const tone = toneOf(l.inventory_item_id ?? l.name);
            const units = unitChoices(item);
            return (
              <li key={l.key} className="rounded-card bg-card p-4 shadow-soft">
                <div className="flex flex-wrap items-center gap-3">
                  <Letter text={l.name} tone={tone} className="size-10 text-base" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{l.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {item
                        ? `${qtyText(item.in_stock)} ${item.base_unit ?? ""} in the store now`
                        : "Not in the store list"}
                    </p>
                  </div>
                  <QtyStepper label={l.name} value={l.quantity} onChange={(n) => set(l.key, { quantity: n })} />
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${l.name}`} onClick={() => onChange(lines.filter((x) => x.key !== l.key))}>
                    <Trash2Icon className="text-muted-foreground" />
                  </Button>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 pl-[52px]">
                  {units.length > 1 ? (
                    units.map((u) => (
                      <button
                        key={u.unit}
                        type="button"
                        onClick={() => set(l.key, { unit: u.unit, pieces_per_unit: u.pieces })}
                        className={cn(
                          "h-8 rounded-full px-3.5 text-sm font-semibold transition-colors",
                          l.unit === u.unit ? cn(tone.bold, "text-white") : cn(tone.tile, tone.ink),
                        )}>
                        {u.unit}
                        {u.pieces > 1 && <span className="font-normal opacity-80"> · {qtyText(u.pieces)} {item?.base_unit}</span>}
                      </button>
                    ))
                  ) : (
                    <span className={cn("inline-flex h-8 items-center rounded-full px-3.5 text-sm font-semibold", tone.tile, tone.ink)}>
                      {l.unit || "piece"}
                    </span>
                  )}
                  {withPrice && (
                    <div className="ml-auto flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">Price for 1 {l.unit || ""}</span>
                      <div className="w-36">
                        <MoneyInput
                          id={`price-${l.key}`}
                          value={l.unit_price ? String(l.unit_price) : ""}
                          onChange={(v) => set(l.key, { unit_price: Math.max(0, Number(v) || 0) })}
                        />
                      </div>
                    </div>
                  )}
                </div>
                {withPrice && item?.last_price != null && (
                  <p className="mt-2 pl-[52px] text-xs text-muted-foreground">
                    {item.last_supplier
                ? t("Last time: {price} for 1 {unit} from {supplier}", { price: formatETB(item.last_price), unit: item.last_price_unit, supplier: item.last_supplier.name })
                : t("Last time: {price} for 1 {unit}", { price: formatETB(item.last_price), unit: item.last_price_unit })}
                  </p>
                )}
                {withPrice && (l.unit_price ?? 0) > 0 && (
                  <p className="mt-1 pl-[52px] text-sm font-semibold tabular-nums">
                    = {formatETB(Math.round(l.quantity * (l.unit_price ?? 0) * 100) / 100)}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Find and tap to add */}
      <div className="space-y-3 rounded-card bg-primary/[0.035] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">{lines.length ? "Add more" : "Tap what you need"}</p>
          <SearchInput value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find an item" wrapperClassName="w-full sm:w-64" />
        </div>
        {items === null ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {[...Array(8)].map((_, i) => (
              <Skeleton key={i} className="h-20 rounded-2xl" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {shown.map((item) => {
              const tone = toneOf(item.id);
              const on = chosen.has(item.id);
              const low = isLow(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => add(item)}
                  className={cn(
                    "group relative flex items-center gap-2.5 rounded-2xl p-3 text-left outline-none transition-all duration-200 focus-visible:ring-4 focus-visible:ring-ring motion-safe:hover:-translate-y-0.5",
                    on ? cn(tone.bold, "text-white shadow-pop") : "bg-card shadow-soft",
                  )}>
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl font-semibold uppercase", on ? "bg-white/20" : cn(tone.tile, tone.ink))}>
                    {on ? <CheckIcon className="size-4" /> : item.name.charAt(0)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{item.name}</span>
                    <span className={cn("block truncate text-xs", on ? "text-white/85" : low ? "font-semibold text-[#b4590f]" : "text-muted-foreground")}>
                      {low ? "Running low · " : ""}
                      {qtyText(item.in_stock)} {item.base_unit}
                    </span>
                  </span>
                  {!on && <PlusIcon className="absolute top-2 right-2 size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />}
                </button>
              );
            })}
            {shown.length === 0 && (
              <p className="col-span-full py-4 text-center text-sm text-muted-foreground">
                {find.trim() ? `“${find.trim()}” is not in the store list. Add it below.` : "The store has no items yet."}
              </p>
            )}
          </div>
        )}

        {/* Something the store doesn't have yet */}
        {addingFree ? (
          <div className="flex flex-wrap items-end gap-2 rounded-2xl bg-card p-3 shadow-soft">
            <div className="min-w-40 flex-1">
              <Field label="Item name" htmlFor="free-name">
                <Input id="free-name" autoFocus value={freeName} onChange={(e) => setFreeName(e.target.value)} placeholder="Example: Paper cups" />
              </Field>
            </div>
            <div className="w-32">
              <Field label="Unit" htmlFor="free-unit">
                <Input id="free-unit" value={freeUnit} onChange={(e) => setFreeUnit(e.target.value)} placeholder="piece" />
              </Field>
            </div>
            <Button
              disabled={!freeName.trim()}
              onClick={() => {
                onChange([
                  ...lines,
                  { key: newKey(), inventory_item_id: null, name: freeName.trim(), quantity: 1, unit: freeUnit.trim() || "piece", pieces_per_unit: 1, ...(withPrice ? { unit_price: 0 } : {}) },
                ]);
                setFreeName("");
                setFreeUnit("");
                setAddingFree(false);
              }}>
              <PlusIcon /> Add
            </Button>
            <Button variant="ghost" onClick={() => setAddingFree(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setAddingFree(true);
              setFreeName(find.trim());
            }}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
            <SparklesIcon className="size-4" /> Something not in the store list
          </button>
        )}
      </div>
    </div>
  );
}

export const isLow = (i: PickItem) => i.min_quantity > 0 && i.in_stock < i.min_quantity;

/** What the line list adds up to (prices as typed). */
export const linesSum = (lines: Line[]) =>
  Math.round(lines.reduce((s, l) => s + l.quantity * (l.unit_price ?? 0), 0) * 100) / 100;

/** Lines as the server wants them. */
export const linesOut = (lines: Line[]) =>
  lines
    .filter((l) => l.quantity > 0)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    .map(({ key: _key, ...l }) => l);
