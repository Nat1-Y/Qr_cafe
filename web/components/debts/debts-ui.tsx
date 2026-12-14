"use client";

import { t } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  Loader2,
  MessageSquareTextIcon,
  PencilIcon,
  PhoneIcon,
  PlusIcon,
  Trash2Icon,
  UserPlusIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import { Debts } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// ── types and small helpers ──────────────────────────────────────────────

export type DebtPerson = {
  id: string;
  name: string;
  phone: string | null;
  note: string | null;
  is_active: boolean;
  owes: number;
  owing_since: string | null;
  last_debt_at: string | null;
  last_payment_at: string | null;
  paid_since: number;
  took_since: number;
  entries: number;
};

export type DebtEntry = {
  id: string;
  kind: "debt" | "payment";
  amount: number;
  note: string | null;
  entry_date: string;
  by: string | null;
  owes_after: number;
};

type PersonDetail = {
  person: { id: string; name: string; phone: string | null; note: string | null; is_active: boolean };
  owes: number;
  took_total: number;
  paid_total: number;
  entries: DebtEntry[];
};

/** After this many days of owing, the card says "Late". */
export const LATE_DAYS = 30;

const avatarTones: Tone[] = [tones.sky, tones.peach, tones.lilac, tones.sea, tones.sun, tones.mint];

/** Same colour for a person every time (from their id). */
export function toneFor(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return avatarTones[Math.abs(h) % avatarTones.length];
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function daysSince(iso: string | null) {
  if (!iso) return null;
  return Math.max(0, Math.round((dayStart(new Date()) - dayStart(new Date(iso))) / 86_400_000));
}

/** "today", "yesterday", "5 days ago". */
export function daysAgo(iso: string | null) {
  const days = daysSince(iso);
  if (days == null) return null;
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

/** "Mon 9 Dec 2026". */
export function longDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Today as YYYY-MM-DD in the owner's own time. */
export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function telLink(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

/** A text message to remind someone, ready in the phone's SMS app. */
export function smsLink(phone: string, name: string, owes: number) {
  const first = name.trim().split(/\s+/)[0] || name;
  const body = `Hello ${first}, this is a friendly reminder that you owe ${formatETB(owes)}. Thank you!`;
  return `sms:${phone.replace(/[^\d+]/g, "")}?body=${encodeURIComponent(body)}`;
}

export function Avatar({ id, name, className }: { id: string; name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-12 shrink-0 place-items-center rounded-2xl text-base font-semibold text-white",
        toneFor(id).bold,
        className,
      )}>
      {initials(name)}
    </span>
  );
}

function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label} {hint && <span className="font-normal text-muted-foreground">({hint})</span>}
      </label>
      {children}
    </div>
  );
}

/** Money box: big numbers, numeric keyboard on phones. */
function AmountInput({ id, value, onChange, autoFocus }: { id: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <div className="relative flex-1">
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
        className="h-12 pr-14 text-xl font-semibold tabular-nums"
      />
      <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-sm font-medium text-muted-foreground">
        ETB
      </span>
    </div>
  );
}

const validAmount = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

// ── Add a debt (pick a person or add a new one) ──────────────────────────

export function AddDebtDialog({
  open,
  people,
  startWith,
  onClose,
  onSaved,
}: {
  open: boolean;
  people: DebtPerson[];
  /** Person to pick at the start (from a card's "+ Took" button). */
  startWith?: DebtPerson | null;
  onClose: () => void;
  onSaved: (personId: string) => void;
}) {
  const [picked, setPicked] = useState<DebtPerson | null>(startWith ?? null);
  const [isNew, setIsNew] = useState(false);
  const [find, setFind] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayStr());
  const [saving, setSaving] = useState(false);

  const matches = useMemo(() => {
    const t = find.trim().toLowerCase();
    const active = people.filter((p) => p.is_active);
    if (!t) return active.slice(0, 8);
    return active.filter((p) => `${p.name} ${p.phone ?? ""}`.toLowerCase().includes(t)).slice(0, 8);
  }, [people, find]);

  const value = validAmount(amount);
  const ready = value != null && (picked != null || (isNew && name.trim() !== ""));

  async function save() {
    if (!ready || value == null) return;
    setSaving(true);
    try {
      let personId = picked?.id;
      if (!personId) {
        const person = await Debts.addPerson({ name: name.trim(), phone: phone.trim() || undefined });
        personId = person.id as string;
      }
      const r = await Debts.addEntry(personId, {
        kind: "debt",
        amount: value,
        note: note.trim() || undefined,
        date: date === todayStr() ? undefined : date,
      });
      toast.success(`Saved. ${picked?.name ?? name.trim()} now owes ${formatETB(r.owes)}.`);
      onSaved(personId);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the debt. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add debt</DialogTitle>
          <DialogDescription>Someone took something and will pay later.</DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          {/* Who */}
          {picked ? (
            <div className="flex items-center gap-3 rounded-card bg-muted/60 p-3">
              <Avatar id={picked.id} name={picked.name} className="size-10 text-sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{picked.name}</p>
                <p className="text-sm text-muted-foreground">
                  {picked.owes > 0 ? `Owes ${formatETB(picked.owes)} now` : "Owes nothing now"}
                </p>
              </div>
              {!startWith && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setPicked(null)}>
                  Change
                </Button>
              )}
            </div>
          ) : isNew ? (
            <div className="space-y-3 rounded-card bg-muted/60 p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">New person</p>
                <Button type="button" variant="ghost" size="sm" onClick={() => setIsNew(false)}>
                  Pick from list
                </Button>
              </div>
              <Field label="Name" htmlFor="debt-new-name">
                <Input id="debt-new-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Example: Abebe Kebede" />
              </Field>
              <Field label="Phone" hint="you can skip this" htmlFor="debt-new-phone">
                <Input id="debt-new-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09…" />
              </Field>
            </div>
          ) : (
            <div className="space-y-2">
              <label htmlFor="debt-find" className="text-sm font-medium">
                Who took it?
              </label>
              <Input
                id="debt-find"
                autoFocus
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder="Type a name or phone"
              />
              <div className="flex flex-wrap gap-2 pt-1">
                {matches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPicked(p)}
                    className="inline-flex h-9 items-center gap-2 rounded-full bg-muted px-3.5 text-sm font-semibold transition-colors hover:bg-primary/10 hover:text-primary focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
                    {p.name}
                    {p.owes > 0 && <span className="text-xs font-medium text-destructive">{formatETB(p.owes)}</span>}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setIsNew(true);
                    setName(find.trim());
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary/10 px-3.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/15 focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
                  <UserPlusIcon className="size-4" />
                  {find.trim() && matches.length === 0 ? `Add "${find.trim()}"` : "New person"}
                </button>
              </div>
            </div>
          )}

          <Field label="How much?" htmlFor="debt-amount">
            <AmountInput id="debt-amount" value={amount} onChange={setAmount} autoFocus={!!startWith} />
          </Field>

          <Field label="What did they take?" hint="you can skip this" htmlFor="debt-note">
            <Input id="debt-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: 2 macchiato, 1 cake" />
          </Field>

          <Field label="Day" htmlFor="debt-date">
            <Input id="debt-date" type="date" max={todayStr()} value={date} onChange={(e) => setDate(e.target.value || todayStr())} />
          </Field>
          {/* Lets Enter save from any box. */}
          <button type="submit" hidden />
        </form>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!ready || saving}>
            {saving && <Loader2 className="animate-spin" />}
            Save debt
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Take a payment ───────────────────────────────────────────────────────

export function PaymentDialog({
  person,
  onClose,
  onSaved,
}: {
  person: Pick<DebtPerson, "id" | "name" | "owes"> | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  // Drawn again for each person (key in the parent), so this starts fresh.
  // The full amount is filled in: most people pay it all.
  const owes = person?.owes ?? 0;
  const [amount, setAmount] = useState(owes > 0 ? String(owes) : "");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayStr());
  const [saving, setSaving] = useState(false);

  const value = validAmount(amount);
  const tooMuch = value != null && value > owes + 0.001;
  const after = value != null ? Math.round((owes - value) * 100) / 100 : owes;

  async function save() {
    if (!person || value == null || tooMuch) return;
    setSaving(true);
    try {
      const r = await Debts.addEntry(person.id, {
        kind: "payment",
        amount: value,
        note: note.trim() || undefined,
        date: date === todayStr() ? undefined : date,
      });
      toast.success(r.owes > 0 ? `Saved. ${person.name} still owes ${formatETB(r.owes)}.` : `Saved. ${person.name} owes nothing now.`);
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the payment. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={person != null} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Take payment</DialogTitle>
          <DialogDescription>{person?.name}</DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          <div className={cn("rounded-card p-4", tones.rose.tile)}>
            <p className={cn("text-sm font-medium", tones.rose.ink)}>They owe</p>
            <p className="text-2xl font-semibold tabular-nums">{formatETB(owes)}</p>
          </div>

          <Field label="Money they paid now" htmlFor="pay-amount">
            <div className="flex gap-2">
              <AmountInput id="pay-amount" value={amount} onChange={setAmount} autoFocus />
              <Button type="button" variant="outline" className="h-12" onClick={() => setAmount(String(owes))}>
                All of it
              </Button>
            </div>
          </Field>
          {value != null && (
            <p className={cn("text-sm", tooMuch ? "font-medium text-destructive" : "text-muted-foreground")}>
              {tooMuch ? (
                `That's more than they owe. Enter ${formatETB(owes)} or less.`
              ) : after > 0 ? (
                <>
                  After this they still owe <b className="text-destructive">{formatETB(after)}</b>.
                </>
              ) : (
                <b className={tones.mint.ink}>All paid. They will owe nothing.</b>
              )}
            </p>
          )}

          <Field label="Note" hint="you can skip this" htmlFor="pay-note">
            <Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: paid by telebirr" />
          </Field>

          <Field label="Day" htmlFor="pay-date">
            <Input id="pay-date" type="date" max={todayStr()} value={date} onChange={(e) => setDate(e.target.value || todayStr())} />
          </Field>
          <button type="submit" hidden />
        </form>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={value == null || tooMuch || saving}>
            {saving && <Loader2 className="animate-spin" />}
            Save payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Edit a person ────────────────────────────────────────────────────────

function EditPersonDialog({
  person,
  onClose,
  onSaved,
}: {
  person: PersonDetail["person"] | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(person?.name ?? "");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [note, setNote] = useState(person?.note ?? "");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!person || !name.trim()) return;
    setSaving(true);
    try {
      await Debts.updatePerson(person.id, { name: name.trim(), phone: phone.trim(), note: note.trim() });
      toast.success("Saved");
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={person != null} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change details</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          <Field label="Name" htmlFor="edit-name">
            <Input id="edit-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Phone" hint="you can skip this" htmlFor="edit-phone">
            <Input id="edit-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Note" hint="you can skip this" htmlFor="edit-note">
            <Input id="edit-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: works at the bank next door" />
          </Field>
          <button type="submit" hidden />
        </form>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!name.trim() || saving}>
            {saving && <Loader2 className="animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── One person: what they owe and their whole history ────────────────────

export function PersonSheet({
  personId,
  onClose,
  onChanged,
  onTook,
  onPaid,
  reloadKey,
}: {
  personId: string | null;
  onClose: () => void;
  /** Something changed here: the list should load again. */
  onChanged: () => void;
  onTook: (p: { id: string; name: string; owes: number }) => void;
  onPaid: (p: { id: string; name: string; owes: number }) => void;
  /** Bumped by the parent after a debt or payment, to load again. */
  reloadKey: number;
}) {
  const [data, setData] = useState<PersonDetail | null>(null);
  const [mine, setMine] = useState(0);
  const [editing, setEditing] = useState(false);
  const [confirmLine, setConfirmLine] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!personId) return;
    let live = true;
    Debts.person(personId)
      .then((d: PersonDetail) => live && setData(d))
      .catch((e) => {
        if (!live) return;
        toast.error(friendlyError(e, "Couldn't load this person. Please try again."));
        onClose();
      });
    return () => {
      live = false;
    };
    // onClose is a fresh function each render; loading again for it isn't needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personId, reloadKey, mine]);

  const shown = data && data.person.id === personId ? data : null;

  async function removeLine(id: string) {
    setBusy(true);
    try {
      await Debts.removeEntry(id);
      toast.success("Line removed");
      setConfirmLine(null);
      setMine((n) => n + 1);
      onChanged();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't remove the line. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  async function removePerson() {
    if (!shown) return;
    setBusy(true);
    try {
      await Debts.removePerson(shown.person.id);
      toast.success(`${shown.person.name} was taken off the list`);
      onChanged();
      onClose();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't remove this person. Please try again."));
    } finally {
      setBusy(false);
      setConfirmRemove(false);
    }
  }

  const p = shown?.person;
  const owes = shown?.owes ?? 0;

  return (
    <>
      <Dialog
        // Hidden (not closed) while "Change details" is open on top.
        open={personId != null && !editing}
        onOpenChange={(o) => {
          if (!o) {
            setConfirmLine(null);
            setConfirmRemove(false);
            onClose();
          }
        }}>
        <DialogContent side="right" className="gap-5">
          {!shown || !p ? (
            <div className="space-y-4 pt-8">
              <DialogTitle className="sr-only">Loading</DialogTitle>
              <Skeleton className="h-16 rounded-card" />
              <Skeleton className="h-28 rounded-card" />
              <Skeleton className="h-40 rounded-card" />
            </div>
          ) : (
            <>
              <DialogHeader className="flex-row items-center gap-3">
                <Avatar id={p.id} name={p.name} />
                <div className="min-w-0">
                  <DialogTitle className="truncate">{p.name}</DialogTitle>
                  <DialogDescription className="truncate">
                    {[p.phone, p.note].filter(Boolean).join(" · ") || "No phone yet"}
                  </DialogDescription>
                </div>
              </DialogHeader>

              {/* What they owe, and the two main actions */}
              <div className={cn("space-y-4 rounded-card p-5", owes > 0 ? tones.rose.tile : tones.mint.tile)}>
                <div>
                  <p className={cn("text-sm font-medium", owes > 0 ? tones.rose.ink : tones.mint.ink)}>
                    {owes > 0 ? "Owes you" : "Owes nothing"}
                  </p>
                  <p className="text-[32px] leading-tight font-semibold tabular-nums">{formatETB(owes)}</p>
                  <p className="text-sm text-muted-foreground">
                    Took {formatETB(shown.took_total)} · paid back {formatETB(shown.paid_total)}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" onClick={() => onTook({ id: p.id, name: p.name, owes })}>
                    <PlusIcon /> Took more
                  </Button>
                  <Button disabled={owes <= 0} onClick={() => onPaid({ id: p.id, name: p.name, owes })}>
                    Paid back
                  </Button>
                </div>
              </div>

              {/* Call, remind, edit */}
              <div className="flex flex-wrap gap-2">
                {p.phone && (
                  <Button variant="secondary" size="sm" asChild>
                    <a href={telLink(p.phone)}>
                      <PhoneIcon /> Call
                    </a>
                  </Button>
                )}
                {p.phone && owes > 0 && (
                  <Button variant="secondary" size="sm" asChild>
                    <a href={smsLink(p.phone, p.name, owes)}>
                      <MessageSquareTextIcon /> Send reminder
                    </a>
                  </Button>
                )}
                <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                  <PencilIcon /> Change details
                </Button>
              </div>

              {/* History */}
              <div className="space-y-2">
                <p className="text-sm font-semibold">History</p>
                {shown.entries.length === 0 ? (
                  <p className="rounded-card bg-muted/60 p-4 text-sm text-muted-foreground">Nothing written down yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {shown.entries.map((e) => {
                      const took = e.kind === "debt";
                      return (
                        <li key={e.id} className="rounded-card bg-muted/50 p-3.5">
                          <div className="flex items-start gap-3">
                            <span
                              className={cn(
                                "grid size-9 shrink-0 place-items-center rounded-full",
                                took ? cn(tones.rose.tile, tones.rose.ink) : cn(tones.mint.tile, tones.mint.ink),
                              )}>
                              {took ? <ArrowUpIcon className="size-4" /> : <ArrowDownIcon className="size-4" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-2">
                                <p className="font-semibold">{took ? "Took" : "Paid back"}</p>
                                <p className={cn("font-semibold tabular-nums", took ? "text-destructive" : tones.mint.ink)}>
                                  {took ? "+" : "−"}
                                  {formatETB(e.amount)}
                                </p>
                              </div>
                              {e.note && <p className="text-sm break-words">{e.note}</p>}
                              <p className="text-xs text-muted-foreground">
                                {longDate(e.entry_date)}
                                {e.by ? ` · ${t("by {by}", { by: e.by })}` : ""} · {t("owed {amount} after", { amount: formatETB(e.owes_after) })}
                              </p>
                            </div>
                            {confirmLine !== e.id && (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                title="Remove this line"
                                aria-label="Remove this line"
                                onClick={() => setConfirmLine(e.id)}>
                                <Trash2Icon className="size-4 text-muted-foreground" />
                              </Button>
                            )}
                          </div>
                          {confirmLine === e.id && (
                            <div className="mt-3 flex items-center justify-end gap-2">
                              <span className="mr-auto text-sm">Remove this line? Only if it was a mistake.</span>
                              <Button variant="ghost" size="sm" onClick={() => setConfirmLine(null)} disabled={busy}>
                                No
                              </Button>
                              <Button variant="destructive" size="sm" onClick={() => removeLine(e.id)} disabled={busy}>
                                {busy && <Loader2 className="animate-spin" />}
                                Remove
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Take off the list */}
              <div className="mt-auto pt-2">
                {owes > 0 ? (
                  <p className="text-xs text-muted-foreground">{t("You can take {name} off the list once they owe nothing.", { name: p.name })}</p>
                ) : confirmRemove ? (
                  <div className="flex items-center justify-end gap-2">
                    <span className="mr-auto text-sm">{t("Take {name} off the list? The history is kept.", { name: p.name })}</span>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(false)} disabled={busy}>
                      No
                    </Button>
                    <Button variant="destructive" size="sm" onClick={removePerson} disabled={busy}>
                      {busy && <Loader2 className="animate-spin" />}
                      Remove
                    </Button>
                  </div>
                ) : (
                  <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmRemove(true)}>
                    <Trash2Icon /> Take off the list
                  </Button>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {editing && p && (
        <EditPersonDialog
          person={p}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setMine((n) => n + 1);
            onChanged();
          }}
        />
      )}
    </>
  );
}
