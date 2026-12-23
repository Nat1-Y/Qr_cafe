"use client";

import { t } from "@/lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import { CheckIcon, ChevronDownIcon, Loader2Icon, PlusIcon, SearchIcon, SendIcon, XIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { UnitSelect } from "@/components/inventory/UnitSelect";
import { StoreRequests, type CatalogStore, type StoreRequest } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { placeTones, toneFor } from "@/components/store/store-theme";
import type { Tone } from "@/components/layout/sidebar/nav-data";
import { AmountPicker, amountText, bigOf } from "./stepper";

type Kind = "item" | "purchase";
type Line = {
  inventory_item_id: string | null;
  name: string;
  unit: string;
  big_unit?: string | null;
  per_big?: number | null;
  quantity: number;
};
type CatalogItem = CatalogStore["items"][number];

const keyOf = (l: Pick<Line, "inventory_item_id" | "name">) => l.inventory_item_id ?? `new:${l.name.toLowerCase()}`;

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-3 text-xl font-bold text-foreground">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-base text-white">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A small coloured store button (where the items go). */
function StoreChoice({ store, tone, on, onPick }: { store: CatalogStore; tone: Tone; on: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      className={cn(
        "inline-flex min-h-14 items-center gap-2 rounded-full px-5 text-lg font-semibold outline-none transition focus-visible:ring-4 focus-visible:ring-ring",
        on ? cn(tone.bold, "text-white shadow-soft") : cn(tone.tile, tone.ink),
      )}>
      {on && <CheckIcon className="size-5" />}
      {store.name}
    </button>
  );
}

/**
 * One store as a wide coloured bar. Tap it and its items open right under
 * it (not at the bottom of the page). Tap again to close.
 */
function StoreBar({
  store,
  tone,
  open,
  picked,
  onToggle,
  children,
}: {
  store: CatalogStore;
  tone: Tone;
  open: boolean;
  picked: number;
  onToggle: () => void;
  children?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  // Bring the store just opened to the top, so its items are right in front
  // (not when the page first opens).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (open) ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [open]);
  return (
    <div ref={ref} className={cn("scroll-mt-20 overflow-hidden rounded-card shadow-soft", open && "ring-4 ring-offset-2 ring-[#16304d]/15")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={cn(
          "relative flex min-h-[4.5rem] w-full items-center gap-3 overflow-hidden px-5 text-left text-white outline-none",
          "transition-[filter] hover:brightness-110 focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-white/60",
          tone.bold,
        )}>
        <span aria-hidden className="pointer-events-none absolute -top-8 -right-8 size-24 rounded-full bg-white/10" />
        <span className="relative min-w-0 flex-1 truncate text-xl leading-tight font-bold">{store.name}</span>
        {picked > 0 && (
          <span className="relative shrink-0 rounded-full bg-white px-3 py-1 text-sm font-bold text-[#16304d]">
            {t("{n} picked", { n: picked })}
          </span>
        )}
        <ChevronDownIcon className={cn("relative size-6 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="bg-card">{children}</div>}
    </div>
  );
}

/** One item: tap the name to add one, or use the big − + buttons. */
function ItemRow({
  item,
  kind,
  qty,
  tone,
  onChange,
}: {
  item: CatalogItem;
  kind: Kind;
  qty: number;
  tone: Tone;
  onChange: (n: number) => void;
}) {
  // null: another store's amount, which a storekeeper may not see.
  const has = item.quantity;
  const empty = kind === "item" && has !== null && has <= 0;
  const max = kind === "item" && has !== null ? has : undefined;
  // Tapping the name adds one: one bottle for drinks counted in shots.
  const one = Math.min(bigOf(item)?.per ?? 1, max ?? Infinity);
  return (
    <li className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3", qty > 0 && tone.tile, empty && "opacity-50")}>
      <button
        type="button"
        disabled={empty}
        onClick={() => qty === 0 && onChange(one)}
        className="flex min-w-0 flex-1 basis-56 items-center gap-3 text-left outline-none">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl text-lg font-bold text-white uppercase", toneFor(item.id).bold)}>
          {qty > 0 ? <CheckIcon className="size-5" /> : item.name.trim().charAt(0) || "?"}
        </span>
        <span className="min-w-0">
          <span data-no-translate className="block text-base leading-snug font-semibold text-foreground">
            {item.name}
          </span>
          {has !== null && (
            <span className="text-sm text-muted-foreground">
              {empty ? t("Empty") : t("Has {amount}", { amount: amountText(has, item) })}
            </span>
          )}
        </span>
      </button>
      {!empty && (
        <div className="ml-auto">
          <AmountPicker value={qty} max={max} onChange={onChange} tone={tone} item={item} />
        </div>
      )}
    </li>
  );
}

/**
 * The one form for both requests.
 *   item:     (your store) → tap the store to take from: its items open right
 *             under it → pick → Send
 *   purchase: tap your store: its items open right under it → pick (or write
 *             a new one) → Send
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
  const openId = kind === "item" ? from : to;
  const listStore = (stores ?? []).find((s) => s.id === openId) ?? null;
  const chosen = Object.values(lines).filter((l) => l.quantity > 0);

  const shownItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (listStore?.items ?? []).filter((i) => !q || i.name.toLowerCase().includes(q));
  }, [listStore, search]);

  function setQty(item: CatalogItem, n: number) {
    setLines((all) => ({
      ...all,
      [item.id]: {
        inventory_item_id: item.id,
        name: item.name,
        unit: item.unit,
        big_unit: item.big_unit,
        per_big: item.per_big,
        quantity: n,
      },
    }));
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

  /** Open a store's items (or close them). Items from another store are kept only for a purchase. */
  function toggleFrom(id: string) {
    setSearch("");
    if (id === from) return setFrom(null);
    const had = chosen.length > 0;
    setFrom(id);
    if (had) {
      setLines({}); // the items belong to the store they come from
      toast(t("One store at a time. Your picked items were cleared."));
    }
  }
  function pickTo(id: string) {
    setSearch("");
    if (id === to) {
      if (kind === "purchase") setTo(null);
      return;
    }
    setTo(id);
    if (kind === "purchase") {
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
        <Skeleton className="h-20 rounded-card" />
        <Skeleton className="h-20 rounded-card" />
        <Skeleton className="h-20 rounded-card" />
      </div>
    );
  }

  if (!myStores.length) {
    return (
      <div className="rounded-card bg-card px-6 py-12 text-center text-base text-muted-foreground shadow-soft">
        You have no store yet. Ask your manager to give you a store.
      </div>
    );
  }

  let step = 0;
  const listTone = listStore ? toneOf(listStore.id) : toneFor("x");

  // The items of the open store: shown right under its bar.
  const itemsPanel = listStore && (
    <div>
      {listStore.items.length > 8 && (
        <div className="p-3">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search…"
              aria-label="Search items"
              className="h-12 rounded-full pl-12 text-base"
            />
          </div>
        </div>
      )}
      {shownItems.length === 0 ? (
        <p className="p-6 text-center text-base text-muted-foreground">
          {listStore.items.length === 0 ? "This store has no items yet." : "No items found."}
        </p>
      ) : (
        <ul className="divide-y divide-border/60">
          {shownItems.map((i) => (
            <ItemRow
              key={i.id}
              item={i}
              kind={kind}
              qty={lines[i.id]?.quantity ?? 0}
              tone={listTone}
              onChange={(n) => setQty(i, n)}
            />
          ))}
        </ul>
      )}

      {/* Purchase: an item that is not in the list */}
      {kind === "purchase" && (
        <div className="space-y-3 border-t border-border/60 bg-muted/30 p-4">
          <p className="text-base font-semibold text-foreground">Not in the list? Write a new item</p>
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem_6rem_auto]">
            <Input placeholder="Item name" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="New item name" className="h-12 text-base" />
            <UnitSelect value={newUnit} onChange={setNewUnit} />
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              placeholder="How many"
              aria-label="New item how many"
              value={newQty}
              onChange={(e) => setNewQty(e.target.value)}
              className="h-12 text-base"
            />
            <Button type="button" size="lg" variant="outline" onClick={addNew}>
              <PlusIcon />
              Add
            </Button>
          </div>
        </div>
      )}
    </div>
  );

  const pickedIn = (storeId: string) =>
    openId === storeId ? chosen.filter((l) => l.inventory_item_id).length : 0;

  return (
    <div className="space-y-8 pb-28">
      {editing?.back_note && (
        <div className="rounded-card bg-[#fdebef] px-5 py-4 text-[#a3304d]">
          <p className="font-semibold">{editing.sent_back_by_name ? t("Sent back by {name}:", { name: editing.sent_back_by_name }) : t("Sent back:")}</p>
          <p>{editing.back_note}</p>
        </div>
      )}

      {kind === "item" ? (
        <>
          {/* Which of my stores (only when there is a choice) */}
          {myStores.length > 1 && (
            <Step n={++step} title="Into which of your stores?">
              <div className="flex flex-wrap gap-3">
                {myStores.map((s) => (
                  <StoreChoice key={s.id} store={s} tone={toneOf(s.id)} on={to === s.id} onPick={() => pickTo(s.id)} />
                ))}
              </div>
            </Step>
          )}

          {to && (
            <Step n={++step} title="Tap the store to take items from">
              {sourceStores.length === 0 ? (
                <p className="rounded-card bg-card p-5 text-base text-muted-foreground shadow-soft">There is no other store.</p>
              ) : (
                <div className="space-y-3">
                  {sourceStores.map((s) => (
                    <StoreBar
                      key={s.id}
                      store={s}
                      tone={toneOf(s.id)}
                      open={from === s.id}
                      picked={pickedIn(s.id)}
                      onToggle={() => toggleFrom(s.id)}>
                      {from === s.id && itemsPanel}
                    </StoreBar>
                  ))}
                </div>
              )}
            </Step>
          )}
        </>
      ) : (
        <Step n={++step} title={myStores.length > 1 ? "Tap your store" : "Pick the items"}>
          <div className="space-y-3">
            {myStores.map((s) => (
              <StoreBar
                key={s.id}
                store={s}
                tone={toneOf(s.id)}
                open={to === s.id}
                picked={pickedIn(s.id)}
                onToggle={() => pickTo(s.id)}>
                {to === s.id && itemsPanel}
              </StoreBar>
            ))}
          </div>
        </Step>
      )}

      {/* What is picked */}
      {chosen.length > 0 && (
        <Step n={++step} title="Your list">
          <ul className="divide-y divide-border/60 overflow-hidden rounded-card bg-card shadow-soft">
            {chosen.map((l) => (
              <li key={keyOf(l)} className="flex items-center gap-3 px-4 py-3 text-base">
                <span className="min-w-0 flex-1 truncate font-semibold text-foreground">
                  <span data-no-translate>{l.name}</span>
                  {!l.inventory_item_id && (
                    <span className="ml-2 rounded-full bg-[#ecf6df] px-2 py-0.5 text-xs font-semibold text-[#4c7f17]">new</span>
                  )}
                </span>
                <span className="font-bold text-foreground tabular-nums">{amountText(l.quantity, l)}</span>
                <button
                  type="button"
                  aria-label={t("Remove {name}", { name: l.name })}
                  onClick={() => setLines((all) => ({ ...all, [keyOf(l)]: { ...l, quantity: 0 } }))}
                  className="grid size-10 place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted focus-visible:ring-4 focus-visible:ring-ring">
                  <XIcon className="size-5" />
                </button>
              </li>
            ))}
          </ul>
          <Textarea
            id="request-note"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            aria-label="Note (optional)"
            className="text-base"
          />
        </Step>
      )}

      {/* Send, always in reach */}
      <div className="sticky bottom-4 z-30 flex justify-center">
        <Button
          size="lg"
          className="h-14 w-full max-w-md text-lg shadow-glow"
          disabled={saving || !chosen.length}
          onClick={send}>
          {saving ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
          {chosen.length ? (chosen.length === 1 ? t("Send (1 item)") : t("Send ({n} items)", { n: chosen.length })) : "Send"}
        </Button>
      </div>
    </div>
  );
}
