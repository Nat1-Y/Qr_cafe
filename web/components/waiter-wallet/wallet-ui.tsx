"use client";

import { t } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { BanknoteIcon, Loader2, Undo2Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input, SearchInput } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Segmented } from "@/components/segmented";
import { tones } from "@/components/layout/sidebar/nav-data";
import { Avatar, longDate } from "@/components/debts/debts-ui";
import {
  WaiterWallet,
  periodLabel,
  periodRange,
  type Period,
  type RewardItem,
  type WalletDetail,
} from "@/lib/waiter-wallet";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Keep only a plain money number while typing: digits and one dot, up to 2 after it. */
export function moneyText(v: string) {
  const clean = v.replace(/,/g, ".").replace(/[^0-9.]/g, "");
  const [whole, ...rest] = clean.split(".");
  return rest.length ? `${whole}.${rest.join("").slice(0, 2)}` : whole;
}

/** "Fri 11 Dec 2026, 14:30". */
export function paidWhen(iso: string) {
  const d = new Date(iso);
  return `${longDate(iso)}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

/** Money box: big numbers, numeric keyboard on phones. */
function AmountInput({ id, value, onChange, autoFocus }: { id: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <div className="relative flex-1">
      <Input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(moneyText(e.target.value))}
        className="h-12 pr-14 text-xl font-semibold tabular-nums"
      />
      <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-sm font-medium text-muted-foreground">
        ETB
      </span>
    </div>
  );
}

// ── Pay a waiter ─────────────────────────────────────────────────────────

export type PayWho = { id: string; name: string; balance: number };

export function PayDialog({ who, onClose, onSaved }: { who: PayWho | null; onClose: () => void; onSaved: () => void }) {
  // Drawn fresh for each waiter (key in the parent). The whole wallet is filled in.
  const balance = who?.balance ?? 0;
  const [amount, setAmount] = useState(balance > 0 ? String(balance) : "");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const n = Number(amount);
  const value = Number.isFinite(n) && n > 0 ? round2(n) : null;
  const tooMuch = value != null && value > balance + 0.001;
  const after = value != null ? round2(balance - value) : balance;

  async function save() {
    if (!who || value == null || tooMuch) return;
    setSaving(true);
    try {
      const r = await WaiterWallet.pay(who.id, { amount: value, note: note.trim() || undefined });
      toast.success(r.balance > 0 ? `Paid. ${formatETB(r.balance)} is still in the wallet.` : `Paid. ${who.name}'s wallet is empty now.`);
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the payment. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={who != null} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Pay {name}", { name: who?.name })}</DialogTitle>
          <DialogDescription>Write down the money you gave from the wallet.</DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          <div className={cn("rounded-card p-4", tones.sea.tile)}>
            <p className={cn("text-sm font-medium", tones.sea.ink)}>In the wallet</p>
            <p className="text-2xl font-semibold tabular-nums">{formatETB(balance)}</p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pay-amount" className="text-sm font-medium">
              Money you paid
            </label>
            <div className="flex gap-2">
              <AmountInput id="pay-amount" value={amount} onChange={setAmount} autoFocus />
              <Button type="button" variant="outline" className="h-12" onClick={() => setAmount(String(balance))}>
                All of it
              </Button>
            </div>
          </div>
          {value != null && (
            <p className={cn("text-sm", tooMuch ? "font-medium text-destructive" : "text-muted-foreground")}>
              {tooMuch
                ? `That's more than the wallet has. Enter ${formatETB(balance)} or less.`
                : after > 0
                  ? `After this, ${formatETB(after)} stays in the wallet.`
                  : "The wallet will be empty."}
            </p>
          )}

          <div className="space-y-1.5">
            <label htmlFor="pay-note" className="text-sm font-medium">
              Note <span className="font-normal text-muted-foreground">(you can skip this)</span>
            </label>
            <Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: cash" />
          </div>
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

// ── One waiter: what they sold and what they were paid ───────────────────

export function WaiterSheet({
  waiter,
  today,
  reloadKey,
  onClose,
  onPay,
  onChanged,
}: {
  waiter: { id: string; name: string } | null;
  today: string;
  reloadKey: number;
  onClose: () => void;
  onPay: (w: PayWho) => void;
  onChanged: () => void;
}) {
  const [period, setPeriod] = useState<Period>("today");
  const [data, setData] = useState<WalletDetail | null>(null);
  const [mine, setMine] = useState(0);
  const [confirmUndo, setConfirmUndo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const id = waiter?.id ?? null;
  useEffect(() => {
    if (!id) return;
    let live = true;
    const { from, to } = periodRange(period, today);
    WaiterWallet.waiter(id, from, to)
      .then((d) => live && setData(d))
      .catch((e) => live && toast.error(friendlyError(e, "Couldn't load this wallet. Please try again.")));
    return () => {
      live = false;
    };
  }, [id, period, today, reloadKey, mine]);

  async function undo(payoutId: string) {
    setBusy(true);
    try {
      await WaiterWallet.undoPay(payoutId);
      toast.success("Payment taken back");
      setConfirmUndo(null);
      setMine((n) => n + 1);
      onChanged();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't take the payment back. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const shown = data && id ? data : null;

  return (
    <Dialog
      open={waiter != null}
      onOpenChange={(o) => {
        if (!o) {
          setConfirmUndo(null);
          setData(null);
          setPeriod("today");
          onClose();
        }
      }}>
      <DialogContent side="right" className="gap-5">
        {!waiter || !shown ? (
          <div className="space-y-4 pt-8">
            <DialogTitle className="sr-only">Loading</DialogTitle>
            <Skeleton className="h-16 rounded-card" />
            <Skeleton className="h-28 rounded-card" />
            <Skeleton className="h-40 rounded-card" />
          </div>
        ) : (
          <>
            <DialogHeader className="flex-row items-center gap-3">
              <Avatar id={waiter.id} name={waiter.name} />
              <div className="min-w-0">
                <DialogTitle className="truncate">{waiter.name}</DialogTitle>
                <DialogDescription>Waiter wallet</DialogDescription>
              </div>
            </DialogHeader>

            <div className={cn("space-y-4 rounded-card p-5", tones.sea.tile)}>
              <div>
                <p className={cn("text-sm font-medium", tones.sea.ink)}>In the wallet</p>
                <p className="text-[32px] leading-tight font-semibold tabular-nums">{formatETB(shown.balance)}</p>
                <p className="text-sm text-muted-foreground">{t("Earned {amount} · paid {amount2}", { amount: formatETB(shown.earned_total), amount2: formatETB(shown.paid_total) })}</p>
              </div>
              <Button
                className="w-full"
                disabled={shown.balance <= 0}
                onClick={() => onPay({ id: waiter.id, name: waiter.name, balance: shown.balance })}>
                <BanknoteIcon /> Pay
              </Button>
            </div>

            {/* What they sold */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">Earned</p>
                <Segmented<Period>
                  aria-label="Which days"
                  value={period}
                  onChange={setPeriod}
                  options={(["today", "week", "month"] as Period[]).map((p) => ({ value: p, label: periodLabel[p] }))}
                />
              </div>
              <ItemLines items={shown.items} total={shown.earned_in_range} empty="Nothing earned in these days." />
            </div>

            {/* Payments */}
            <div className="space-y-2">
              <p className="text-sm font-semibold">Payments</p>
              {shown.payouts.length === 0 ? (
                <p className="rounded-card bg-muted/60 p-4 text-sm text-muted-foreground">No payments yet.</p>
              ) : (
                <ul className="space-y-2">
                  {shown.payouts.map((p) => (
                    <li key={p.id} className="rounded-card bg-muted/50 p-3.5">
                      <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="font-semibold">Paid</p>
                            <p className="font-semibold tabular-nums">{formatETB(p.amount)}</p>
                          </div>
                          {p.note && <p className="text-sm break-words">{p.note}</p>}
                          <p className="text-xs text-muted-foreground">
                            {paidWhen(p.paid_at)}
                            {p.by_name ? ` · by ${p.by_name}` : ""}
                          </p>
                        </div>
                        {confirmUndo !== p.id && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Take this payment back"
                            aria-label="Take this payment back"
                            onClick={() => setConfirmUndo(p.id)}>
                            <Undo2Icon className="size-4 text-muted-foreground" />
                          </Button>
                        )}
                      </div>
                      {confirmUndo === p.id && (
                        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-card p-2.5">
                          <p className="text-sm">Take this payment back?</p>
                          <div className="flex gap-1.5">
                            <Button size="sm" variant="ghost" onClick={() => setConfirmUndo(null)} disabled={busy}>
                              No
                            </Button>
                            <Button size="sm" variant="destructive" onClick={() => undo(p.id)} disabled={busy}>
                              Yes, take back
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Items sold with the money each one gave. Used by the owner and the waiter. */
export function ItemLines({
  items,
  total,
  empty,
}: {
  items: WalletDetail["items"];
  total: number;
  empty: string;
}) {
  if (items.length === 0) {
    return <p className="rounded-card bg-muted/60 p-4 text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="rounded-card bg-muted/50 p-1.5">
      <ul>
        {items.map((i) => (
          <li key={i.id ?? i.name} className="flex items-center justify-between gap-3 px-3 py-2.5">
            <p className="min-w-0 truncate">
              <span className="font-medium">{i.name}</span>
              <span className="text-muted-foreground"> × {i.qty}</span>
            </p>
            <p className="shrink-0 font-semibold tabular-nums">{formatETB(i.earned)}</p>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-3 rounded-xl bg-card px-3 py-2.5">
        <p className="font-semibold">Total</p>
        <p className={cn("font-semibold tabular-nums", tones.sea.ink)}>{formatETB(total)}</p>
      </div>
    </div>
  );
}

// ── Money per item ───────────────────────────────────────────────────────

export function RewardsEditor({ onSaved }: { onSaved: () => void }) {
  const [items, setItems] = useState<RewardItem[] | null>(null);
  const [since, setSince] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    WaiterWallet.rewards()
      .then((d) => {
        if (!live) return;
        setItems(d.items);
        setSince(d.since);
        setDraft(Object.fromEntries(d.items.map((i) => [i.id, i.reward > 0 ? String(i.reward) : ""])));
        setFailed(false);
      })
      .catch((e) => {
        if (!live) return;
        toast.error(friendlyError(e, "Couldn't load the menu. Please try again."));
        setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [reload]);

  const changed = useMemo(
    () =>
      (items ?? []).filter((i) => {
        const v = Number(draft[i.id] || 0);
        return round2(Number.isFinite(v) ? v : -1) !== i.reward;
      }).length,
    [items, draft],
  );
  const bad = useMemo(
    () => Object.values(draft).some((v) => v !== "" && !(Number.isFinite(Number(v)) && Number(v) >= 0)),
    [draft],
  );
  const withMoney = (items ?? []).filter((i) => i.reward > 0).length;

  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    const map = new Map<string, RewardItem[]>();
    for (const i of items ?? []) {
      if (term && !`${i.name} ${i.category ?? ""}`.toLowerCase().includes(term)) continue;
      const key = i.category || "Other";
      map.set(key, [...(map.get(key) ?? []), i]);
    }
    return [...map.entries()];
  }, [items, search]);

  async function save() {
    if (!items || bad) return;
    setSaving(true);
    try {
      const body = Object.fromEntries(items.map((i) => [i.id, draft[i.id] === "" ? 0 : Number(draft[i.id])]));
      const d = await WaiterWallet.saveRewards(body);
      setItems(d.items);
      setSince(d.since);
      setDraft(Object.fromEntries(d.items.map((i) => [i.id, i.reward > 0 ? String(i.reward) : ""])));
      toast.success("Saved. This counts from today.");
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  if (failed && !items) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-12 text-center shadow-soft">
        <p className="font-semibold">Couldn&apos;t load the menu.</p>
        <Button variant="outline" onClick={() => setReload((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  }
  if (!items) return <Skeleton className="h-96 rounded-card" />;

  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {t("How much a waiter gets for each one sold.")} {t("{withMoney} of {total} items have money", { withMoney, total: items.length })}
          {since ? ` · ${t("since {date}", { date: longDate(since) })}` : ""}. {t("A change counts from today.")}
        </p>
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search items"
          wrapperClassName="sm:w-60"
        />
      </div>

      {items.length === 0 ? (
        <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">
          Your menu is empty. Add items on the Menu page first.
        </p>
      ) : groups.length === 0 ? (
        <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">No item matches.</p>
      ) : (
        groups.map(([category, list]) => (
          <section key={category} className="rounded-card bg-card p-2 shadow-soft">
            <p className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{category}</p>
            <ul>
              {list.map((i) => (
                <li key={i.id} className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-muted/40">
                  <div className="min-w-0 flex-1">
                    <p className={cn("truncate font-medium", !i.available && "text-muted-foreground")}>{i.name}</p>
                    <p className="text-xs text-muted-foreground">{t("Price {amount}", { amount: formatETB(i.price) })}</p>
                  </div>
                  <div className="relative w-32 shrink-0">
                    <Input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      aria-label={t("Money for {name}", { name: i.name })}
                      value={draft[i.id] ?? ""}
                      onChange={(e) => setDraft((d) => ({ ...d, [i.id]: moneyText(e.target.value) }))}
                      className="h-10 pr-12 text-right font-semibold tabular-nums"
                    />
                    <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">
                      ETB
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {/* Save bar: shows when something changed */}
      {changed > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
          <div className="flex w-full max-w-md items-center justify-between gap-3 rounded-full bg-card py-2 pr-2 pl-5 shadow-pop">
            <p className="text-sm font-medium">
              {bad ? "Check the numbers." : `${changed} ${changed === 1 ? "change" : "changes"}`}
            </p>
            <div className="flex gap-1.5">
              <Button
                variant="ghost"
                disabled={saving}
                onClick={() => setDraft(Object.fromEntries(items.map((i) => [i.id, i.reward > 0 ? String(i.reward) : ""])))}>
                Undo
              </Button>
              <Button onClick={save} disabled={saving || bad}>
                {saving && <Loader2 className="animate-spin" />}
                Save
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
