"use client";

import { t } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import { CheckIcon, Loader2Icon, MinusIcon, PlusIcon, SearchIcon, SendIcon, XIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { UnitSelect } from "@/components/inventory/UnitSelect";
import { StoreRequests, type CatalogStore, type StoreRequest } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { placeTones, toneFor } from "@/components/store/store-theme";
import type { Tone } from "@/components/layout/sidebar/nav-data";

type Kind = "item" | "purchase";
type Line = { inventory_item_id: string | null; name: string; unit: string; quantity: number };

const keyOf = (l: Pick<Line, "inventory_item_id" | "name">) => l.inventory_item_id ?? `new:${l.name.toLowerCase()}`;

/** − [ n ] + */
function Stepper({ value, max, onChange, tone }: { value: number; max?: number; onChange: (n: number) => void; tone: Tone }) {
  const set = (n: number) => onChange(Math.max(0, max != null ? Math.min(max, n) : n));
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label="Less"
        disabled={value <= 0}
        onClick={() => set(value - 1)}
        className="grid size-9 place-items-center rounded-full bg-muted text-foreground outline-none transition-colors hover:bg-muted/70 focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-40">
        <MinusIcon className="size-4" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        aria-label="How many"
        value={value || ""}
        placeholder="0"
        onChange={(e) => set(Math.floor(Number(e.target.value) || 0))}
        className="h-9 w-14 rounded-xl bg-muted/60 text-center text-sm font-semibold text-foreground tabular-nums outline-none focus-visible:ring-4 focus-visible:ring-ring"
      />
      <button
        type="button"
        aria-label="More"
        disabled={max != null && value >= max}
        onClick={() => set(value + 1)}
        className={cn(
          "grid size-9 place-items-center rounded-full text-white outline-none transition-[filter] hover:brightness-110 focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-40",
          tone.bold,
        )}>
        <PlusIcon className="size-4" />
      </button>
    </div>
  );
}

/** One coloured store card to tap. */
function StorePick({ store, tone, on, onPick, sub }: { store: CatalogStore; tone: Tone; on: boolean; onPick: () => void; sub?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      className={cn(
        "relative flex min-h-24 flex-col justify-between overflow-hidden rounded-card p-4 text-left text-white outline-none",
        "transition-[transform,filter,box-shadow] duration-200 hover:brightness-110 focus-visible:ring-4 focus-visible:ring-ring",
        tone.bold,
        on ? "shadow-soft ring-4 ring-offset-2 ring-[#16304d]/20" : "opacity-90",
      )}>
      <span aria-hidden className="pointer-events-none absolute -top-8 -right-8 size-24 rounded-full bg-white/10" />
      <span className="relative flex items-start justify-between gap-2">
        <span className="text-lg leading-tight font-semibold">{store.name}</span>
        {on && (
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white text-[#16304d]">
            <CheckIcon className="size-4" />
          </span>
        )}
      </span>
      {sub && <span className="relative text-sm text-white/85">{sub}</span>}
    </button>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-3 text-lg font-semibold text-foreground">
        <span className="grid size-8 place-items-center rounded-full bg-primary text-sm text-white">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * The one form for both requests.
 *   item:     pick the store to take from → pick items → note → Send
 *   purchase: pick your store → pick items (or type a new one) → note → Send
 */
export function RequestForm({ kind, editId, backHref }: { kind: Kind; editId?: string | null; backHref: string }) {
  const router = useRouter();
  const [stores, setStores] = useState<CatalogStore[] | null>(null);
  const [mine, setMine] = useState<string[]>([]);
  const [to, setTo] = useState<string | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState("piece");
  const [newQty, setNewQty] = useState("");
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<StoreRequest | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([StoreRequests.catalog(), editId ? StoreRequests.get(editId) : Promise.resolve(null)])
      .then(([cat, req]) => {
        if (!live) return;
        setStores(cat.stores);
        setMine(cat.my_store_ids);
        if (req) {
          setEditing(req);
          setTo(req.to?.id ?? null);
          setFrom(req.from?.id ?? null);
          setNote(req.note ?? "");
          setLines(Object.fromEntries(req.items.map((l) => [keyOf(l), { ...l }])));
        } else if (cat.my_store_ids.length === 1) {
          setTo(cat.my_store_ids[0]);
        }
      })
      .catch((e) => toast.error(friendlyError(e)));
    return () => {
      live = false;
    };
  }, [editId]);

  const tones = useMemo(() => placeTones(stores ?? []), [stores]);
  const toneOf = (id: string) => tones[id] ?? toneFor(id);
  const myStores = (stores ?? []).filter((s) => mine.includes(s.id));
  // Item request: take from any other store. Purchase: the items of my store.
  const sourceStores = (stores ?? []).filter((s) => s.id !== to);
  const listStore = (stores ?? []).find((s) => s.id === (kind === "item" ? from : to)) ?? null;
  const chosen = Object.values(lines).filter((l) => l.quantity > 0);

  const shownItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (listStore?.items ?? []).filter((i) => !q || i.name.toLowerCase().includes(q));
  }, [listStore, search]);

  function setQty(item: { id: string; name: string; unit: string }, n: number) {
    setLines((all) => ({ ...all, [item.id]: { inventory_item_id: item.id, name: item.name, unit: item.unit, quantity: n } }));
  }

  function addNew() {
    const name = newName.trim().replace(/\s+/g, " ");
    const qty = Math.floor(Number(newQty));
    if (!name) return toast.error("Enter the item name.");
    if (!newUnit.trim()) return toast.error("Pick a unit.");
    if (!(qty > 0)) return toast.error("Enter how many.");
    const known = listStore?.items.find((i) => i.name.toLowerCase() === name.toLowerCase());
    if (known) {
      setQty(known, qty);
    } else {
      const line = { inventory_item_id: null, name, unit: newUnit.trim(), quantity: qty };
      setLines((all) => ({ ...all, [keyOf(line)]: line }));
    }
    setNewName("");
    setNewQty("");
  }

  function pickFrom(id: string) {
    if (id === from) return;
    setFrom(id);
    setSearch("");
    setLines({}); // items belong to the store they come from
  }
  function pickTo(id: string) {
    if (id === to) return;
    setTo(id);
    if (kind === "purchase") {
      setSearch("");
      setLines((all) => Object.fromEntries(Object.entries(all).filter(([, l]) => !l.inventory_item_id)));
    } else if (from === id) {
      setFrom(null);
      setLines({});
    }
  }

  async function send() {
    if (!to) return toast.error(kind === "item" ? "Pick the store the items go to." : "Pick your store.");
    if (kind === "item" && !from) return toast.error("Pick the store to take items from.");
    if (!chosen.length) return toast.error("Pick at least one item.");
    const body = {
      kind,
      to_location_id: to,
      from_location_id: kind === "item" ? from : null,
      note: note.trim(),
      items: chosen.map((l) => ({
        inventory_item_id: l.inventory_item_id,
        name: l.name,
        unit: l.unit,
        quantity: l.quantity,
      })),
    };
    setSaving(true);
    try {
      if (editing) await StoreRequests.resend(editing.id, body);
      else await StoreRequests.create(body);
      toast.success("Sent");
      router.push(backHref);
    } catch (e) {
      toast.error(friendlyError(e));
      setSaving(false);
    }
  }

  if (stores === null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 rounded-card" />
        <Skeleton className="h-64 rounded-card" />
      </div>
    );
  }

  if (!myStores.length) {
    return (
      <div className="rounded-card bg-card px-6 py-12 text-center text-sm text-muted-foreground shadow-soft">
        You have no store yet. Ask your manager to give you a store.
      </div>
    );
  }

  let step = 0;
  const listTone = listStore ? toneOf(listStore.id) : toneFor("x");

  return (
    <div className="space-y-8 pb-24">
      {editing?.back_note && (
        <div className="rounded-card bg-[#fdebef] px-5 py-4 text-[#a3304d]">
          <p className="font-semibold">{editing.sent_back_by_name ? t("Sent back by {name}:", { name: editing.sent_back_by_name }) : t("Sent back:")}</p>
          <p>{editing.back_note}</p>
        </div>
      )}

      {/* Which of my stores (only when there is a choice) */}
      {myStores.length > 1 && (
        <Step n={++step} title={kind === "item" ? "Into which of your stores?" : "Your store"}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {myStores.map((s) => (
              <StorePick
                key={s.id}
                store={s}
                tone={toneOf(s.id)}
                on={to === s.id}
                onPick={() => pickTo(s.id)}
                sub={`${s.items.length} ${s.items.length === 1 ? "item" : "items"}`}
              />
            ))}
          </div>
        </Step>
      )}

      {kind === "item" && to && (
        <Step n={++step} title="Take items from which store?">
          {sourceStores.length === 0 ? (
            <p className="rounded-card bg-card p-5 text-sm text-muted-foreground shadow-soft">There is no other store.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {sourceStores.map((s) => (
                <StorePick
                  key={s.id}
                  store={s}
                  tone={toneOf(s.id)}
                  on={from === s.id}
                  onPick={() => pickFrom(s.id)}
                />
              ))}
            </div>
          )}
        </Step>
      )}

      {/* The items of the picked store */}
      {listStore && (
        <Step n={++step} title={`Pick items from ${listStore.name}`}>
          <div className="overflow-hidden rounded-card bg-card shadow-soft">
            {listStore.items.length > 6 && (
              <div className="border-b border-border/60 p-3">
                <div className="relative">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search…"
                    aria-label="Search items"
                    className="rounded-full pl-10"
                  />
                </div>
              </div>
            )}
            {shownItems.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                {listStore.items.length === 0 ? "This store has no items yet." : "No items found."}
              </p>
            ) : (
              <ul className="max-h-[28rem] divide-y divide-border/60 overflow-y-auto">
                {shownItems.map((i) => {
                  const qty = lines[i.id]?.quantity ?? 0;
                  const t = toneFor(i.id);
                  // null: another store's amount, which a storekeeper may not see.
                  const has = i.quantity;
                  const empty = kind === "item" && has !== null && has <= 0;
                  return (
                    <li key={i.id} className={cn("flex items-center gap-3 px-4 py-3", qty > 0 && listTone.tile, empty && "opacity-50")}>
                      <span className={cn("grid size-10 shrink-0 place-items-center rounded-2xl font-semibold text-white uppercase", t.bold)}>
                        {i.name.trim().charAt(0) || "?"}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-foreground">{i.name}</span>
                        {has !== null && (
                          <span className="text-xs text-muted-foreground">
                            {kind === "item" ? (empty ? "Empty" : `Has ${has} ${i.unit}`) : `${has} ${i.unit} now`}
                          </span>
                        )}
                      </span>
                      {!empty && (
                        <Stepper
                          value={qty}
                          max={kind === "item" && has !== null ? has : undefined}
                          onChange={(n) => setQty(i, n)}
                          tone={listTone}
                        />
                      )}
                      <span className="hidden w-12 text-sm text-muted-foreground sm:block">{i.unit}</span>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Purchase: an item that is not in the list */}
            {kind === "purchase" && (
              <div className="space-y-3 border-t border-border/60 bg-muted/30 p-4">
                <p className="text-sm font-semibold text-foreground">Not in the list? Write a new item</p>
                <div className="grid gap-3 sm:grid-cols-[1fr_10rem_6rem_auto]">
                  <Input placeholder="Item name" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="New item name" />
                  <UnitSelect value={newUnit} onChange={setNewUnit} />
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    placeholder="How many"
                    aria-label="New item how many"
                    value={newQty}
                    onChange={(e) => setNewQty(e.target.value)}
                  />
                  <Button type="button" variant="outline" onClick={addNew}>
                    <PlusIcon />
                    Add
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Step>
      )}

      {/* What is picked */}
      {chosen.length > 0 && (
        <Step n={++step} title="Your list">
          <ul className="divide-y divide-border/60 overflow-hidden rounded-card bg-card shadow-soft">
            {chosen.map((l) => (
              <li key={keyOf(l)} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                  {l.name}
                  {!l.inventory_item_id && (
                    <span className="ml-2 rounded-full bg-[#ecf6df] px-2 py-0.5 text-[11px] font-semibold text-[#4c7f17]">new</span>
                  )}
                </span>
                <span className="font-semibold text-foreground tabular-nums">
                  {l.quantity} <span className="font-medium text-muted-foreground">{l.unit}</span>
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${l.name}`}
                  onClick={() => setLines((all) => ({ ...all, [keyOf(l)]: { ...l, quantity: 0 } }))}
                  className="grid size-8 place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted focus-visible:ring-4 focus-visible:ring-ring">
                  <XIcon className="size-4" />
                </button>
              </li>
            ))}
          </ul>
          <div className="space-y-2">
            <Label htmlFor="request-note">Note (optional)</Label>
            <Textarea id="request-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </Step>
      )}

      {/* Send, always in reach */}
      <div className="sticky bottom-4 z-30 flex justify-center">
        <Button size="lg" className="w-full max-w-md shadow-glow" disabled={saving || !chosen.length} onClick={send}>
          {saving ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
          {chosen.length ? `Send (${chosen.length} ${chosen.length === 1 ? "item" : "items"})` : "Send"}
        </Button>
      </div>
    </div>
  );
}
