"use client";
import { t } from "@/lib/i18n";
/* eslint-disable react-hooks/set-state-in-effect -- forms reset when a dialog opens; lists reload when a filter changes */

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import { CheckIcon, ClipboardListIcon, Loader2, PlusIcon, SendIcon, ShieldCheckIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input, SearchInput } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { tones } from "@/components/layout/sidebar/nav-data";
import { toneOf } from "@/components/buying/buying-theme";
import {
  BackToBuying,
  ChoiceCards,
  DecisionNote,
  Field,
  ItemPicker,
  linesOut,
  linesSum,
  newKey,
  plural,
  qtyText,
  todayStr,
  useBuyingMe,
} from "@/components/buying/buying-ui";
import { SupplierDialog, placeChoices } from "@/components/buying/buying-dialogs";
import type { Line, OrderDetail, PickItem, Place, RequestRow, Supplier } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Vat = "inside" | "add" | "none";
const round2 = (n: number) => Math.round(n * 100) / 100;

function totals(sum: number, vat: Vat) {
  if (vat === "none") return { subtotal: round2(sum), vat: 0, total: round2(sum) };
  if (vat === "inside") {
    const subtotal = round2(sum / 1.15);
    return { subtotal, vat: round2(sum - subtotal), total: round2(sum) };
  }
  return { subtotal: round2(sum), vat: round2(sum * 0.15), total: round2(sum * 1.15) };
}

export default function NewOrderPage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-96 max-w-4xl rounded-card" />}>
      <NewOrder />
    </Suspense>
  );
}

function NewOrder() {
  const router = useRouter();
  const params = useSearchParams();
  const editId = params.get("edit");
  const startReqs = useMemo(() => (params.get("requests") ?? "").split(",").filter(Boolean), [params]);
  const { me } = useBuyingMe();

  const [items, setItems] = useState<PickItem[] | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
  const [places, setPlaces] = useState<Place[]>([]);
  const [approved, setApproved] = useState<RequestRow[]>([]);
  const [reqIds, setReqIds] = useState<string[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [supplier, setSupplier] = useState<string | null>(null);
  const [findSup, setFindSup] = useState("");
  const [place, setPlace] = useState<string | null>(null);
  const [expected, setExpected] = useState("");
  const [vat, setVat] = useState<Vat>("inside");
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState<OrderDetail | null>(null);
  const [addSup, setAddSup] = useState(false);
  const [busy, setBusy] = useState<"send" | "save" | null>(null);

  useEffect(() => {
    Buying.items().then(setItems).catch((e) => toast.error(friendlyError(e)));
    Buying.suppliers()
      .then((s: Supplier[]) => setSuppliers(s.filter((x) => x.is_active)))
      .catch((e) => toast.error(friendlyError(e)));
    Buying.locations()
      .then((p: Place[]) => {
        setPlaces(p);
        setPlace((cur) => cur ?? p.find((x) => x.is_default)?.id ?? p[0]?.id ?? null);
      })
      .catch(() => {});
    if (!editId)
      Buying.requests({ scope: "all", status: "approved" })
        .then((r: RequestRow[]) => {
          setApproved(r);
          // Requests chosen on the list come in already.
          const chosen = r.filter((x) => startReqs.includes(x.id));
          if (chosen.length) {
            setReqIds(chosen.map((x) => x.id));
            setLines(mergeLines([], chosen));
          }
        })
        .catch(() => {});
  }, [editId, startReqs]);

  useEffect(() => {
    if (!editId) return;
    Buying.order(editId)
      .then((d: OrderDetail) => {
        setEditing(d);
        setSupplier(d.order.supplier_id);
        setPlace(d.order.location_id);
        setExpected(d.order.expected_date ?? "");
        setNote(d.order.note ?? "");
        setVat(!d.order.vat_percent ? "none" : d.order.prices_include_vat ? "inside" : "add");
        setLines(
          d.items.map((i) => ({
            key: newKey(),
            inventory_item_id: i.inventory_item_id,
            name: i.name,
            quantity: i.quantity,
            unit: i.unit,
            pieces_per_unit: i.pieces_per_unit,
            unit_price: i.unit_price,
          })),
        );
      })
      .catch((e) => toast.error(friendlyError(e, "Couldn't open this buy order.")));
  }, [editId]);

  // Fill in last prices for lines that came from requests.
  useEffect(() => {
    if (!items) return;
    setLines((ls) =>
      ls.map((l) => {
        if ((l.unit_price ?? 0) > 0 || !l.inventory_item_id) return l;
        const it = items.find((i) => i.id === l.inventory_item_id);
        return it?.last_price != null && it.last_price_unit === l.unit ? { ...l, unit_price: it.last_price } : l;
      }),
    );
  }, [items, lines.length]);

  function mergeLines(base: Line[], reqs: RequestRow[]) {
    const out = [...base];
    for (const r of reqs) {
      for (const i of r.items) {
        const same = out.find((l) => l.inventory_item_id && l.inventory_item_id === i.inventory_item_id && l.unit === i.unit);
        if (same) same.quantity = Math.round((same.quantity + i.quantity) * 1000) / 1000;
        else out.push({ key: newKey(), inventory_item_id: i.inventory_item_id, name: i.name, quantity: i.quantity, unit: i.unit, pieces_per_unit: i.pieces_per_unit, unit_price: 0 });
      }
    }
    return out;
  }

  function toggleReq(r: RequestRow) {
    if (reqIds.includes(r.id)) {
      setReqIds(reqIds.filter((x) => x !== r.id));
      // Take its amounts off again.
      setLines((ls) =>
        ls
          .map((l) => {
            const i = r.items.find((x) => x.inventory_item_id && x.inventory_item_id === l.inventory_item_id && x.unit === l.unit);
            return i ? { ...l, quantity: Math.round((l.quantity - i.quantity) * 1000) / 1000 } : l;
          })
          .filter((l) => l.quantity > 0),
      );
    } else {
      setReqIds([...reqIds, r.id]);
      setLines((ls) => mergeLines(ls.map((l) => ({ ...l })), [r]));
    }
  }

  const shownSuppliers = useMemo(() => {
    const t = findSup.trim().toLowerCase();
    return (suppliers ?? []).filter((s) => !t || `${s.name} ${s.what_they_sell ?? ""}`.toLowerCase().includes(t)).slice(0, 12);
  }, [suppliers, findSup]);

  const sums = totals(linesSum(lines), vat);
  const limit = me?.settings.approval_limit ?? 0;
  const autoOk = me?.abilities.approve || (limit > 0 && sums.total <= limit);
  const noPrice = lines.some((l) => !(l.unit_price && l.unit_price > 0));
  const ready = supplier && lines.length > 0;

  async function submit(send: boolean) {
    if (!ready) return;
    setBusy(send ? "send" : "save");
    try {
      const body = {
        supplier_id: supplier,
        location_id: place,
        expected_date: expected || null,
        note: note.trim() || null,
        prices_include_vat: vat !== "add",
        vat_percent: vat === "none" ? 0 : 15,
        items: linesOut(lines),
        request_ids: reqIds,
        submit: send,
      };
      const d: OrderDetail = editing ? await Buying.editOrder(editing.order.id, body) : await Buying.createOrder(body);
      toast.success(!send ? "Saved. Send it when you are ready." : d.order.status === "approved" ? "Saved and approved." : "Sent for approval.");
      router.push(`/dashboard/buying/orders/${d.order.id}`);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the buy order. Please try again."));
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <BackToBuying href="/dashboard/buying/orders" label="Buy orders" />
      <div>
        <h1 className="text-[26px] leading-tight font-medium tracking-[-0.02em] sm:text-title">{editing ? `Fix ${editing.order.code}` : "New buy order"}</h1>
        <p className="text-muted-foreground">Choose the supplier, the items and the prices.</p>
      </div>
      {editing && <DecisionNote status={editing.order.status} note={editing.order.decision_note} by={editing.order.decided_by_name} />}

      {/* 1. Supplier */}
      <Step n={1} title="Supplier">
        {suppliers === null ? (
          <Skeleton className="h-20 rounded-2xl" />
        ) : (
          <div className="space-y-3">
            {suppliers.length > 6 && <SearchInput value={findSup} onChange={(e) => setFindSup(e.target.value)} placeholder="Find a supplier" wrapperClassName="sm:w-64" />}
            {suppliers.length > 0 && (
              <ChoiceCards
                ariaLabel="Supplier"
                options={shownSuppliers.map((s) => ({
                  value: s.id,
                  label: s.name,
                  sub: (s.owes ?? 0) > 0 ? `You owe ${formatETB(s.owes ?? 0)}` : s.what_they_sell ?? s.phone ?? undefined,
                  tone: toneOf(s.id),
                }))}
                value={supplier}
                onChange={setSupplier}
              />
            )}
            <Button variant="outline" onClick={() => setAddSup(true)}>
              <PlusIcon /> {suppliers.length ? "New supplier" : "Add your first supplier"}
            </Button>
          </div>
        )}
      </Step>

      {/* 2. Approved requests */}
      {!editing && approved.length > 0 && (
        <Step n={2} title="Approved requests" hint="Tap to add their items">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {approved.map((r) => {
              const on = reqIds.includes(r.id);
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => toggleReq(r)}
                  aria-pressed={on}
                  className={cn("flex items-start gap-3 rounded-2xl p-3.5 text-left transition-all", on ? cn(tones.sky.bold, "text-white shadow-pop") : cn(tones.sky.tile, "hover:brightness-[0.97]"))}>
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", on ? "bg-white/20" : cn("bg-white/70", tones.sky.ink))}>
                    {on ? <CheckIcon className="size-4" /> : <ClipboardListIcon className="size-4" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">
                      {r.code} · {r.requested_by_name}
                    </span>
                    <span className={cn("block truncate text-xs", on ? "text-white/85" : "text-muted-foreground")}>
                      {r.items.map((i) => `${i.name} ${qtyText(i.quantity)}`).join(", ")}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </Step>
      )}

      {/* 3. Items and prices */}
      <Step n={editing || !approved.length ? 2 : 3} title="Items and prices">
        <ItemPicker items={items} lines={lines} onChange={setLines} withPrice />
      </Step>

      {/* 4. The rest */}
      <Step n={editing || !approved.length ? 3 : 4} title="Delivery and VAT">
        <div className="space-y-4">
          <Field label="Prices and VAT">
            <ChoiceCards<Vat>
              ariaLabel="VAT"
              value={vat}
              onChange={setVat}
              options={[
                { value: "inside", label: "VAT is inside", sub: "Prices have 15% VAT", tone: tones.mint },
                { value: "add", label: "Add 15% VAT", sub: "Prices are before VAT", tone: tones.sun },
                { value: "none", label: "No VAT", sub: "No receipt with VAT", tone: tones.sea },
              ]}
            />
          </Field>
          {places.length > 1 && (
            <Field label="Goods go to">
              <ChoiceCards ariaLabel="Store location" options={placeChoices(places)} value={place} onChange={setPlace} />
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Day it should come" hint="you can skip this" htmlFor="exp">
              <Input id="exp" type="date" min={todayStr()} value={expected} onChange={(e) => setExpected(e.target.value)} />
            </Field>
            <Field label="Note for the supplier" hint="you can skip this" htmlFor="po-note">
              <Textarea id="po-note" rows={1} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
        </div>
      </Step>

      {/* Totals + send */}
      <div className="glass sticky bottom-3 z-30 space-y-3 rounded-card p-4 shadow-pop sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="text-sm text-muted-foreground">
            <p>
              {plural(lines.length, "item")} · {t("before VAT {amount}", { amount: formatETB(sums.subtotal) })} · {t("VAT {amount}", { amount: formatETB(sums.vat) })}
            </p>
            <p className={cn("mt-1 inline-flex items-center gap-1.5 font-medium", autoOk ? tones.mint.ink : tones.sun.ink)}>
              <ShieldCheckIcon className="size-4" />
              {autoOk
                ? me?.abilities.approve
                  ? "You can approve: it is approved when you send it."
                  : `Up to ${formatETB(limit)}: goes through by itself.`
                : "Needs approval from the owner or a manager."}
            </p>
          </div>
          <p className="text-[28px] leading-none font-semibold tabular-nums">{formatETB(sums.total)}</p>
        </div>
        {noPrice && lines.length > 0 && <p className="text-sm font-medium text-destructive">Some items have no price yet.</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => submit(false)} disabled={!ready || !!busy}>
            {busy === "save" && <Loader2 className="animate-spin" />}
            Save, send later
          </Button>
          <Button className={cn("h-12 px-6 text-base text-white", tones.berry.bold)} onClick={() => submit(true)} disabled={!ready || !!busy}>
            {busy === "send" ? <Loader2 className="animate-spin" /> : <SendIcon />}
            {editing ? "Send again" : autoOk ? "Save buy order" : "Send for approval"}
          </Button>
        </div>
      </div>

      <SupplierDialog
        open={addSup}
        onClose={() => setAddSup(false)}
        onSaved={(s) => {
          setAddSup(false);
          setSuppliers((list) => [...(list ?? []), s]);
          setSupplier(s.id);
        }}
      />
    </div>
  );
}

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-card bg-card p-5 shadow-soft sm:p-6">
      <h2 className="flex items-center gap-3 text-lg font-semibold">
        <span className={cn("grid size-8 place-items-center rounded-full text-sm text-white", tones.berry.bold)}>{n}</span>
        {title}
        {hint && <span className="text-sm font-normal text-muted-foreground">· {hint}</span>}
      </h2>
      {children}
    </section>
  );
}
