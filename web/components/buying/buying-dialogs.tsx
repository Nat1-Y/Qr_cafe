"use client";
import { t } from "@/lib/i18n";
/* eslint-disable react-hooks/set-state-in-effect -- forms reset when a dialog opens; lists reload when a filter changes */

import { useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import {
  BanknoteIcon,
  Building2Icon,
  CreditCardIcon,
  Loader2,
  ReceiptTextIcon,
  SmartphoneIcon,
  WalletIcon,
  WarehouseIcon,
  type IconType,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { tones } from "@/components/layout/sidebar/nav-data";
import { Buying } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { ChoiceCards, Field, Letter, MoneyInput, qtyText, todayStr, type Choice } from "./buying-ui";
import { toneOf } from "./buying-theme";
import type { OrderDetail, OrderLine, Place, Supplier } from "./buying-types";

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

function NumBox({ id, value, onChange, max, label }: { id: string; value: string; onChange: (v: string) => void; max?: number; label: string }) {
  return (
    <Input
      id={id}
      aria-label={label}
      type="number"
      inputMode="decimal"
      min={0}
      max={max}
      step="any"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-11 w-24 text-center text-lg font-semibold tabular-nums"
    />
  );
}

export function placeChoices(places: Place[]): Choice<string>[] {
  return places.map((p) => ({ value: p.id, label: p.name, sub: p.is_default ? "Main location" : undefined, icon: WarehouseIcon, tone: toneOf(p.id) }));
}

// ── simple yes / no with an optional note ────────────────────────────────

export function ConfirmDialog({
  open,
  title,
  text,
  confirm,
  danger,
  noteLabel,
  noteRequired,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  text?: React.ReactNode;
  confirm: string;
  danger?: boolean;
  noteLabel?: string;
  noteRequired?: boolean;
  onClose: () => void;
  onConfirm: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setNote("");
  }, [open]);
  async function go() {
    setBusy(true);
    try {
      await onConfirm(note.trim());
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {text && <DialogDescription>{text}</DialogDescription>}
        </DialogHeader>
        {noteLabel && (
          <Field label={noteLabel} hint={noteRequired ? undefined : "you can skip this"} htmlFor="confirm-note">
            <Textarea id="confirm-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            No, go back
          </Button>
          <Button variant={danger ? "destructive" : "default"} onClick={go} disabled={busy || (noteRequired && !note.trim())}>
            {busy && <Loader2 className="animate-spin" />}
            {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── count goods in ───────────────────────────────────────────────────────

type Count = { took: string; refused: string; reason: string };

export function ReceiveDialog({
  order,
  open,
  onClose,
  onDone,
}: {
  order: { id: string; code: string; supplier_name: string | null; location_id: string | null; items: OrderLine[] } | null;
  open: boolean;
  onClose: () => void;
  onDone: (d: OrderDetail) => void;
}) {
  const [places, setPlaces] = useState<Place[]>([]);
  const [place, setPlace] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, Count>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const lines = useMemo(() => (order?.items ?? []).filter((l) => l.still_to_come > 0), [order]);

  useEffect(() => {
    if (!open || !order) return;
    // Everything still to come is filled in: most deliveries are complete.
    setCounts(Object.fromEntries(lines.map((l) => [l.id, { took: String(l.still_to_come), refused: "", reason: "" }])));
    setNote("");
    Buying.locations()
      .then((p: Place[]) => {
        setPlaces(p);
        setPlace(order.location_id ?? p.find((x) => x.is_default)?.id ?? p[0]?.id ?? null);
      })
      .catch((e) => toast.error(friendlyError(e)));
    // Start fresh only when the window opens (or another order is opened).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, order?.id]);

  const set = (id: string, patch: Partial<Count>) => setCounts((c) => ({ ...c, [id]: { ...c[id], ...patch } }));
  const problems = lines
    .map((l) => {
      const c = counts[l.id];
      if (!c) return null;
      const took = Number(c.took) || 0;
      const refused = Number(c.refused) || 0;
      if (took < 0 || refused < 0) return `${l.name}: numbers can't be below 0.`;
      if (round3(took + refused) > l.still_to_come + 0.0005) return `${l.name}: only ${qtyText(l.still_to_come)} ${l.unit ?? ""} are still to come.`;
      if (refused > 0 && !c.reason.trim()) return `${l.name}: write why you didn't take some.`;
      return null;
    })
    .filter(Boolean) as string[];
  const any = lines.some((l) => (Number(counts[l.id]?.took) || 0) > 0 || (Number(counts[l.id]?.refused) || 0) > 0);

  async function save() {
    if (!order || problems.length || !any) return;
    setBusy(true);
    try {
      const d = await Buying.receive(order.id, {
        location_id: place,
        note: note.trim() || undefined,
        lines: lines.map((l) => ({
          order_item_id: l.id,
          accepted: Number(counts[l.id]?.took) || 0,
          rejected: Number(counts[l.id]?.refused) || 0,
          reason: counts[l.id]?.reason.trim() || undefined,
        })),
      });
      toast.success("Saved. The store is updated.");
      onDone(d);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Goods came in</DialogTitle>
          <DialogDescription>{t("{code} · {supplier_name}. Count what came. Write what you didn't take and why.", { code: order?.code, supplier_name: order?.supplier_name })}</DialogDescription>
        </DialogHeader>

        <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
          {lines.map((l) => {
            const c = counts[l.id] ?? { took: "", refused: "", reason: "" };
            const tone = toneOf(l.inventory_item_id ?? l.name);
            return (
              <div key={l.id} className="rounded-2xl bg-muted/50 p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Letter text={l.name} tone={tone} className="size-10 text-base" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{l.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Still to come: <b className="text-foreground">{qtyText(l.still_to_come)} {l.unit}</b>
                    </p>
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="text-center">
                      <p className={cn("mb-1 text-xs font-semibold", tones.mint.ink)}>Took</p>
                      <NumBox id={`took-${l.id}`} label={t("{name} took", { name: l.name })} value={c.took} onChange={(v) => set(l.id, { took: v })} />
                    </div>
                    <div className="text-center">
                      <p className={cn("mb-1 text-xs font-semibold", tones.rose.ink)}>Didn&apos;t take</p>
                      <NumBox id={`ref-${l.id}`} label={t("{name} didn't take", { name: l.name })} value={c.refused} onChange={(v) => set(l.id, { refused: v })} />
                    </div>
                  </div>
                </div>
                {(Number(c.refused) || 0) > 0 && (
                  <Input
                    className="mt-3"
                    aria-label={t("Why you didn't take {name}", { name: l.name })}
                    placeholder="Why? Example: torn sack, wrong size"
                    value={c.reason}
                    onChange={(e) => set(l.id, { reason: e.target.value })}
                  />
                )}
              </div>
            );
          })}
        </div>

        {places.length > 1 && (
          <Field label="Put it in">
            <ChoiceCards ariaLabel="Store location" options={placeChoices(places)} value={place} onChange={setPlace} />
          </Field>
        )}
        <Field label="Note" hint="you can skip this" htmlFor="recv-note">
          <Input id="recv-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: driver came late" />
        </Field>
        {problems.length > 0 && <p className="text-sm font-medium text-destructive">{problems[0]}</p>}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy || problems.length > 0 || !any}>
            {busy && <Loader2 className="animate-spin" />}
            Save goods in
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── the supplier's bill ──────────────────────────────────────────────────

export function BillDialog({ detail, open, onClose, onDone }: { detail: OrderDetail | null; open: boolean; onClose: () => void; onDone: (d: OrderDetail) => void }) {
  const expected = detail?.money.not_billed ?? 0;
  const [total, setTotal] = useState("");
  const [no, setNo] = useState("");
  const [day, setDay] = useState(todayStr());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setTotal(expected > 0 ? String(expected) : "");
      setNo("");
      setDay(todayStr());
      setNote("");
    }
  }, [open, expected]);

  const value = Number(total);
  const ok = Number.isFinite(value) && value > 0;
  const diff = ok ? round2(value - expected) : 0;

  async function save() {
    if (!detail || !ok) return;
    setBusy(true);
    try {
      const d = await Buying.addBill(detail.order.id, { total: value, supplier_invoice_no: no.trim() || undefined, invoice_date: day, note: note.trim() || undefined });
      toast.success("Bill saved");
      onDone(d);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the bill. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Write the supplier&apos;s bill</DialogTitle>
          <DialogDescription>
            {detail?.order.code} · {detail?.supplier?.name}
          </DialogDescription>
        </DialogHeader>
        <div className={cn("rounded-card p-4", tones.sun.tile)}>
          <p className={cn("text-sm font-medium", tones.sun.ink)}>Goods that came in, not billed yet</p>
          <p className="text-2xl font-semibold tabular-nums">{formatETB(expected)}</p>
        </div>
        <Field label="Total on their bill (with VAT)" htmlFor="bill-total">
          <MoneyInput id="bill-total" big autoFocus value={total} onChange={setTotal} />
        </Field>
        {ok && (
          <p className={cn("text-sm font-medium", Math.abs(diff) < 0.01 ? tones.mint.ink : "text-destructive")}>
            {Math.abs(diff) < 0.01
              ? "Matches the goods that came in."
              : diff > 0
                ? `${formatETB(diff)} more than the goods that came in. Check it with the supplier.`
                : `${formatETB(-diff)} less than the goods that came in.`}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Their bill number" hint="you can skip this" htmlFor="bill-no">
            <Input id="bill-no" value={no} onChange={(e) => setNo(e.target.value)} placeholder="Example: 000123" />
          </Field>
          <Field label="Bill date" htmlFor="bill-day">
            <Input id="bill-day" type="date" max={todayStr()} value={day} onChange={(e) => setDay(e.target.value || todayStr())} />
          </Field>
        </div>
        {detail?.supplier && (
          <p className="text-xs text-muted-foreground">
            {detail.supplier.credit_days > 0 ? `Pay within ${detail.supplier.credit_days} days of the bill date.` : "This supplier wants to be paid at once."}
          </p>
        )}
        <Field label="Note" hint="you can skip this" htmlFor="bill-note">
          <Input id="bill-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!ok || busy}>
            {busy && <Loader2 className="animate-spin" />}
            Save bill
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── send goods back ──────────────────────────────────────────────────────

export function ReturnDialog({
  items,
  orderId,
  editReturn,
  open,
  onClose,
  onDone,
}: {
  items: OrderLine[];
  orderId: string;
  /** Fix a return that was sent back. */
  editReturn?: { id: string; reason: string | null; lines: { order_item_id: string; quantity: number }[] } | null;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  // When fixing a return, its own amounts can be used again.
  const can = (l: OrderLine) => l.can_return + (editReturn?.lines.find((x) => x.order_item_id === l.id)?.quantity ?? 0);
  const lines = items.filter((l) => can(l) > 0);
  useEffect(() => {
    if (!open) return;
    setQty(Object.fromEntries((editReturn?.lines ?? []).map((l) => [l.order_item_id, String(l.quantity)])));
    setReason(editReturn?.reason ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editReturn?.id]);

  const total = round2(lines.reduce((s, l) => s + (Number(qty[l.id]) || 0) * l.gross_price, 0));
  const tooMuch = lines.find((l) => (Number(qty[l.id]) || 0) > can(l) + 0.0005);
  const ready = total > 0 && reason.trim() && !tooMuch;

  async function save() {
    if (!ready) return;
    setBusy(true);
    try {
      const body = { reason: reason.trim(), lines: lines.map((l) => ({ order_item_id: l.id, quantity: Number(qty[l.id]) || 0 })).filter((l) => l.quantity > 0) };
      if (editReturn) await Buying.editReturn(editReturn.id, body);
      else await Buying.startReturn(orderId, body);
      toast.success(editReturn ? "Sent again for approval" : "Return saved");
      onDone();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the return. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editReturn ? "Fix the return" : "Send goods back"}</DialogTitle>
          <DialogDescription>Bad or wrong goods go back to the supplier. When it is approved, they leave the store and the money comes off what you owe.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[45vh] space-y-2.5 overflow-y-auto pr-1">
          {lines.length === 0 && <p className="text-sm text-muted-foreground">Nothing from this order can be sent back.</p>}
          {lines.map((l) => (
            <div key={l.id} className="flex items-center gap-3 rounded-2xl bg-muted/50 p-3.5">
              <Letter text={l.name} tone={toneOf(l.inventory_item_id ?? l.name)} className="size-10 text-base" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{l.name}</p>
                <p className="text-xs text-muted-foreground">{t("Up to {qtyText} {unit} · {amount} each", { qtyText: qtyText(can(l)), unit: l.unit, amount: formatETB(l.gross_price) })}</p>
              </div>
              <NumBox id={`ret-${l.id}`} label={t("{name} to send back", { name: l.name })} value={qty[l.id] ?? ""} onChange={(v) => setQty((q) => ({ ...q, [l.id]: v }))} />
            </div>
          ))}
        </div>
        <Field label="Why are you sending it back?" htmlFor="ret-reason">
          <Textarea id="ret-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Example: the sugar was wet" />
        </Field>
        <div className={cn("flex items-center justify-between rounded-2xl p-4", tones.peach.tile)}>
          <span className={cn("text-sm font-medium", tones.peach.ink)}>Money back from the supplier</span>
          <span className="text-xl font-semibold tabular-nums">{formatETB(total)}</span>
        </div>
        {tooMuch && <p className="text-sm font-medium text-destructive">{t("{name}: you can send back up to {qtyText}.", { name: tooMuch.name, qtyText: qtyText(can(tooMuch)) })}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!ready || busy}>
            {busy && <Loader2 className="animate-spin" />}
            {editReturn ? "Send again" : "Send for approval"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── pay a supplier ───────────────────────────────────────────────────────

const METHOD_ICONS: Record<string, IconType> = {
  cash: BanknoteIcon,
  bank: Building2Icon,
  telebirr: SmartphoneIcon,
  cheque: ReceiptTextIcon,
  other: WalletIcon,
};
const METHODS: Choice<string>[] = [
  { value: "cash", label: "Cash", icon: METHOD_ICONS.cash, tone: tones.mint },
  { value: "bank", label: "Bank", icon: METHOD_ICONS.bank, tone: tones.ocean },
  { value: "telebirr", label: "telebirr", icon: METHOD_ICONS.telebirr, tone: tones.sky },
  { value: "cheque", label: "Cheque", icon: METHOD_ICONS.cheque, tone: tones.sun },
  { value: "other", label: "Other", icon: CreditCardIcon, tone: tones.lilac },
];

export function PayDialog({
  suppliers,
  startWith,
  open,
  onClose,
  onDone,
}: {
  /** Suppliers we owe (for picking). */
  suppliers: Supplier[];
  startWith?: Supplier | null;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [pick, setPick] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<string | null>("cash");
  const [ref, setRef] = useState("");
  const [day, setDay] = useState(todayStr());
  const [toExpenses, setToExpenses] = useState(true);
  const [busy, setBusy] = useState(false);
  const owed = suppliers.filter((s) => (s.owes ?? 0) > 0);
  const chosen = startWith ?? owed.find((s) => s.id === pick) ?? null;
  const owes = chosen?.owes ?? 0;

  useEffect(() => {
    if (!open) return;
    setPick(startWith?.id ?? null);
    setAmount(startWith?.owes && startWith.owes > 0 ? String(startWith.owes) : "");
    setMethod("cash");
    setRef("");
    setDay(todayStr());
    setToExpenses(true);
    // Start fresh only when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startWith?.id]);

  const value = Number(amount);
  const ok = chosen && Number.isFinite(value) && value > 0 && value <= owes + 0.001 && method;

  async function save() {
    if (!ok || !chosen) return;
    setBusy(true);
    try {
      await Buying.pay({ supplier_id: chosen.id, amount: value, method, reference: ref.trim() || undefined, date: day, add_to_expenses: toExpenses });
      const after = round2(owes - value);
      toast.success(after > 0 ? `Saved. You still owe ${chosen.name} ${formatETB(after)}.` : `Saved. You owe ${chosen.name} nothing now.`);
      onDone();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the payment. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Pay a supplier</DialogTitle>
          <DialogDescription>{chosen ? chosen.name : "Who are you paying?"}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
          {!startWith && (
            owed.length ? (
              <ChoiceCards
                ariaLabel="Supplier"
                columns="sm:grid-cols-2"
                options={owed.map((s) => ({ value: s.id, label: s.name, sub: `You owe ${formatETB(s.owes ?? 0)}`, tone: toneOf(s.id) }))}
                value={pick}
                onChange={(v) => {
                  setPick(v);
                  const s = owed.find((x) => x.id === v);
                  setAmount(s?.owes ? String(s.owes) : "");
                }}
              />
            ) : (
              <p className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">You don&apos;t owe any supplier now. Write their bill first.</p>
            )
          )}
          {chosen && (
            <>
              <div className={cn("rounded-card p-4", tones.rose.tile)}>
                <p className={cn("text-sm font-medium", tones.rose.ink)}>You owe them</p>
                <p className="text-2xl font-semibold tabular-nums">{formatETB(owes)}</p>
              </div>
              <Field label="Paying now" htmlFor="pay-amount">
                <div className="flex gap-2">
                  <div className="flex-1">
                    <MoneyInput id="pay-amount" big value={amount} onChange={setAmount} />
                  </div>
                  <Button type="button" variant="outline" className="h-12" onClick={() => setAmount(String(owes))}>
                    All of it
                  </Button>
                </div>
              </Field>
              {Number.isFinite(value) && value > 0 && (
                <p className={cn("text-sm", value > owes + 0.001 ? "font-medium text-destructive" : "text-muted-foreground")}>
                  {value > owes + 0.001
                    ? `That's more than you owe. Enter ${formatETB(owes)} or less.`
                    : round2(owes - value) > 0
                      ? `After this you still owe ${formatETB(round2(owes - value))}.`
                      : "All paid. You will owe them nothing."}
                </p>
              )}
              <Field label="How?">
                <ChoiceCards ariaLabel="How you pay" options={METHODS} value={method} onChange={setMethod} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Reference" hint="you can skip this" htmlFor="pay-ref">
                  <Input id="pay-ref" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Example: bank slip number" />
                </Field>
                <Field label="Day" htmlFor="pay-day">
                  <Input id="pay-day" type="date" max={todayStr()} value={day} onChange={(e) => setDay(e.target.value || todayStr())} />
                </Field>
              </div>
              <label className="flex items-center justify-between gap-3 rounded-2xl bg-muted/50 p-3.5">
                <span>
                  <span className="block text-sm font-semibold">Add to expenses</span>
                  <span className="block text-xs text-muted-foreground">So Profit counts this money.</span>
                </span>
                <Switch checked={toExpenses} onCheckedChange={setToExpenses} />
              </label>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!ok || busy}>
            {busy && <Loader2 className="animate-spin" />}
            Save payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── add or change a supplier ─────────────────────────────────────────────

const PAY_DAYS: Choice<string>[] = [
  { value: "0", label: "At once", sub: "Cash on delivery", tone: tones.mint },
  { value: "7", label: "In 7 days", tone: tones.sky },
  { value: "15", label: "In 15 days", tone: tones.ocean },
  { value: "30", label: "In 30 days", tone: tones.lilac },
];

export function SupplierDialog({ supplier, open, onClose, onSaved }: { supplier?: Supplier | null; open: boolean; onClose: () => void; onSaved: (s: Supplier) => void }) {
  const empty = { name: "", contact_person: "", phone: "", address: "", tin: "", bank_account: "", what_they_sell: "", note: "", credit_days: "0" };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setF(
      supplier
        ? {
            name: supplier.name,
            contact_person: supplier.contact_person ?? "",
            phone: supplier.phone ?? "",
            address: supplier.address ?? "",
            tin: supplier.tin ?? "",
            bank_account: supplier.bank_account ?? "",
            what_they_sell: supplier.what_they_sell ?? "",
            note: supplier.note ?? "",
            credit_days: String(supplier.credit_days ?? 0),
          }
        : empty,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, supplier]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const days = Number(f.credit_days);
  const custom = !PAY_DAYS.some((d) => d.value === f.credit_days);

  async function save() {
    if (!f.name.trim()) return;
    setBusy(true);
    try {
      const body = { ...f, credit_days: Number.isFinite(days) ? days : 0 };
      const s = supplier ? await Buying.editSupplier(supplier.id, body) : await Buying.addSupplier(body);
      toast.success(supplier ? "Saved" : "Supplier added");
      onSaved(s);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the supplier. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{supplier ? "Change supplier" : "Add a supplier"}</DialogTitle>
          <DialogDescription>Who you buy from. Only the name is needed.</DialogDescription>
        </DialogHeader>
        <form
          className="max-h-[62vh] space-y-4 overflow-y-auto pr-1"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          <Field label="Name" htmlFor="sup-name">
            <Input id="sup-name" autoFocus value={f.name} onChange={set("name")} placeholder="Example: Abebe Trading" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Phone" hint="you can skip this" htmlFor="sup-phone">
              <Input id="sup-phone" type="tel" inputMode="tel" value={f.phone} onChange={set("phone")} placeholder="09…" />
            </Field>
            <Field label="Person to talk to" hint="you can skip this" htmlFor="sup-contact">
              <Input id="sup-contact" value={f.contact_person} onChange={set("contact_person")} />
            </Field>
          </div>
          <Field label="What they sell" hint="you can skip this" htmlFor="sup-sell">
            <Input id="sup-sell" value={f.what_they_sell} onChange={set("what_they_sell")} placeholder="Example: sugar, flour, oil" />
          </Field>
          <Field label="When do you pay them?">
            <ChoiceCards ariaLabel="When you pay" columns="sm:grid-cols-4" options={PAY_DAYS} value={custom ? null : f.credit_days} onChange={(v) => setF((x) => ({ ...x, credit_days: v }))} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="TIN" hint="you can skip this" htmlFor="sup-tin">
              <Input id="sup-tin" value={f.tin} onChange={set("tin")} />
            </Field>
            <Field label="Bank account" hint="you can skip this" htmlFor="sup-bank">
              <Input id="sup-bank" value={f.bank_account} onChange={set("bank_account")} placeholder="Example: CBE 1000…" />
            </Field>
          </div>
          <Field label="Address" hint="you can skip this" htmlFor="sup-address">
            <Input id="sup-address" value={f.address} onChange={set("address")} />
          </Field>
          <Field label="Note" hint="you can skip this" htmlFor="sup-note">
            <Textarea id="sup-note" rows={2} value={f.note} onChange={set("note")} />
          </Field>
          <button type="submit" hidden />
        </form>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!f.name.trim() || busy}>
            {busy && <Loader2 className="animate-spin" />}
            {supplier ? "Save" : "Add supplier"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
