"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import {
  ArrowUpRightIcon,
  BanknoteIcon,
  Building2Icon,
  CheckCircle2Icon,
  Loader2,
  PhoneIcon,
  WalletIcon,
} from "@/components/icons";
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
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { StoreStat } from "@/components/store/store-cards";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import { Organizations } from "@/lib/resources";
import { getUser } from "@/lib/auth";
import { isAllAccessRole } from "@/lib/permissions";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { useIsClient } from "@/hooks/use-is-client";

type Company = {
  id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  is_active: boolean;
  open_orders: number;
  open_total: number;
  owes: number;
  credit_left: number;
  oldest_open_at: string | null;
  last_payment_at: string | null;
};

type Debts = {
  companies: Company[];
  totals: { owed: number; companies_owing: number; open_orders: number; paid_since: number };
};

type Show = "owe" | "all";

const avatarTones: Tone[] = [tones.sky, tones.peach, tones.lilac, tones.sea, tones.sun, tones.mint];

/** Same colour for a company every time (from its id). */
function toneFor(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return avatarTones[Math.abs(h) % avatarTones.length];
}

/** "today", "yesterday", "5 days ago". */
function daysAgo(iso: string | null) {
  if (!iso) return null;
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(new Date(iso))) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

function monthStartIso() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
}

export default function DebtsPage() {
  const isClient = useIsClient();
  const canTake = isClient && isAllAccessRole(getUser()?.role);

  const [data, setData] = useState<Debts | null>(null);
  const [show, setShow] = useState<Show>("owe");
  const [search, setSearch] = useState("");
  const [paying, setPaying] = useState<Company | null>(null);

  // Bumped after a payment to load the list again.
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    Organizations.debts(monthStartIso())
      .then((d: Debts) => live && setData(d))
      .catch((e) => {
        if (!live) return;
        toast.error(friendlyError(e, "Couldn't load debts. Please try again."));
        setData((d) => d ?? { companies: [], totals: { owed: 0, companies_owing: 0, open_orders: 0, paid_since: 0 } });
      });
    return () => {
      live = false;
    };
  }, [reload]);

  const list = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.companies ?? []).filter((c) => {
      if (show === "owe" && !(c.owes > 0)) return false;
      if (!term) return true;
      return `${c.name} ${c.contact_name ?? ""} ${c.phone ?? ""}`.toLowerCase().includes(term);
    });
  }, [data, show, search]);

  const totals = data?.totals;

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <PageHeader
        title="Debts"
        description="Money companies owe you for orders on their account."
        action={
          <SearchInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search companies"
            wrapperClassName="sm:w-64"
          />
        }
      />

      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        <StoreStat label="Owed to you" value={totals ? formatETB(totals.owed) : "…"} icon={WalletIcon} tone={tones.rose} />
        <StoreStat
          label="Companies that owe"
          value={totals ? totals.companies_owing : "…"}
          icon={Building2Icon}
          tone={tones.peach}
        />
        <StoreStat
          label="Paid back this month"
          value={totals ? formatETB(totals.paid_since) : "…"}
          icon={BanknoteIcon}
          tone={tones.mint}
        />
      </div>

      <Segmented<Show>
        aria-label="Which companies"
        value={show}
        onChange={setShow}
        options={[
          { value: "owe", label: "They owe" },
          { value: "all", label: "All companies" },
        ]}
      />

      <div className="space-y-3">
        {data === null ? (
          [...Array(3)].map((_, i) => <Skeleton key={i} className="h-32 rounded-card" />)
        ) : list.length === 0 ? (
          <EmptyState show={show} searching={search.trim() !== ""} />
        ) : (
          list.map((c) => <CompanyCard key={c.id} company={c} canTake={canTake} onTake={() => setPaying(c)} />)
        )}
      </div>

      {data && !canTake && isClient && (data.totals.owed ?? 0) > 0 && (
        <p className="text-center text-sm text-muted-foreground">Only the owner can take debt payments.</p>
      )}

      <TakePaymentDialog
        key={paying?.id ?? "closed"}
        company={paying}
        onClose={() => setPaying(null)}
        onDone={() => {
          setPaying(null);
          setReload((n) => n + 1);
        }}
      />
    </div>
  );
}

function EmptyState({ show, searching }: { show: Show; searching: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-14 text-center shadow-soft">
      <span className={cn("grid size-14 place-items-center rounded-full", tones.mint.tile, tones.mint.ink)}>
        <CheckCircle2Icon className="size-7" />
      </span>
      <p className="text-lg font-semibold">
        {searching ? "No company matches." : show === "owe" ? "Nobody owes you money." : "No company accounts yet."}
      </p>
      <p className="max-w-sm text-sm text-muted-foreground">
        {searching
          ? "Try another name or phone number."
          : show === "owe"
            ? "When a company orders on its account and doesn't pay, it shows here."
            : "Add companies in People → Company accounts."}
      </p>
      {!searching && show === "all" && (
        <Button variant="outline" asChild>
          <Link href="/dashboard/customers">Company accounts</Link>
        </Button>
      )}
    </div>
  );
}

function CompanyCard({ company: c, canTake, onTake }: { company: Company; canTake: boolean; onTake: () => void }) {
  const tone = toneFor(c.id);
  const owes = c.owes > 0;
  // Credit already on the account covers some open orders: one tap uses it.
  const canUseCredit = !owes && c.open_orders > 0;
  const oldest = daysAgo(c.oldest_open_at);
  const lastPaid = daysAgo(c.last_payment_at);

  return (
    <div className="flex flex-col gap-4 rounded-card bg-card p-5 shadow-soft sm:flex-row sm:items-center sm:gap-5">
      <div className="flex min-w-0 flex-1 items-start gap-4">
        <span
          aria-hidden
          className={cn("grid size-12 shrink-0 place-items-center rounded-2xl text-lg font-semibold text-white", tone.bold)}>
          {c.name.trim().charAt(0).toUpperCase() || "?"}
        </span>
        <div className="min-w-0 space-y-1">
          <p className="truncate text-base font-semibold">
            {c.name}
            {!c.is_active && <span className="ml-2 text-xs font-medium text-muted-foreground">(turned off)</span>}
          </p>
          {(c.contact_name || c.phone) && (
            <p className="truncate text-sm text-muted-foreground">
              {[c.contact_name, c.phone].filter(Boolean).join(" · ")}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            {c.open_orders > 0
              ? `${c.open_orders} unpaid ${c.open_orders === 1 ? "order" : "orders"}${oldest ? ` · oldest ${oldest}` : ""}`
              : "No unpaid orders"}
            {" · "}
            {lastPaid ? `last paid ${lastPaid}` : "no payment yet"}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 sm:justify-end">
        <div className="text-left sm:text-right">
          {owes ? (
            <>
              <p className="text-xs font-semibold text-destructive">Owes</p>
              <p className="text-2xl leading-tight font-semibold text-destructive tabular-nums">{formatETB(c.owes)}</p>
            </>
          ) : (
            <>
              <p className={cn("text-xs font-semibold", tones.mint.ink)}>All paid</p>
              <p className="text-sm font-medium text-muted-foreground tabular-nums">
                {c.credit_left > 0 ? `${formatETB(c.credit_left)} credit left` : "Nothing owed"}
              </p>
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {c.phone && (
            <Button variant="ghost" size="icon" asChild title={`Call ${c.phone}`}>
              <a href={`tel:${c.phone.replace(/\s+/g, "")}`}>
                <PhoneIcon />
              </a>
            </Button>
          )}
          <Button variant="ghost" size="icon" asChild title="Open company account">
            <Link href={`/dashboard/customers/${c.id}`}>
              <ArrowUpRightIcon />
            </Link>
          </Button>
          {canTake && (owes || canUseCredit) && (
            <Button onClick={onTake} variant={owes ? "default" : "outline"}>
              {owes ? "Take payment" : "Use credit"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function TakePaymentDialog({
  company,
  onClose,
  onDone,
}: {
  company: Company | null;
  onClose: () => void;
  onDone: () => void;
}) {
  // The dialog is drawn again for each company (key), so these start fresh.
  // The full amount is filled in: most companies pay it all.
  const [amount, setAmount] = useState(() => (company && company.owes > 0 ? String(company.owes) : ""));
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const owes = company?.owes ?? 0;
  const creditOnly = company != null && owes === 0;

  const value = creditOnly ? 0 : Number(amount);
  const valid = Number.isFinite(value) && (creditOnly ? true : value > 0);
  const after = Math.round((owes - (Number.isFinite(value) ? value : 0)) * 100) / 100;

  async function save() {
    if (!company || !valid) return;
    setSaving(true);
    try {
      const r = await Organizations.takeDebtPayment(company.id, {
        amount: value,
        notes: notes.trim() || undefined,
      });
      const n = Number(r?.paid_orders ?? 0);
      toast.success(
        n > 0 ? `Saved. ${n} ${n === 1 ? "order" : "orders"} marked paid.` : "Payment saved.",
      );
      onDone();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the payment. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={company != null} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{creditOnly ? "Use their credit" : "Take payment"}</DialogTitle>
          <DialogDescription>{company?.name}</DialogDescription>
        </DialogHeader>

        {creditOnly ? (
          <p className="text-sm text-muted-foreground">
            {company?.name} has {formatETB(company?.credit_left ?? 0)} left after its unpaid orders. Their unpaid
            orders will be marked paid using money already on their account.
          </p>
        ) : (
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

            <div className="space-y-1.5">
              <label htmlFor="debt-amount" className="text-sm font-medium">
                Money they paid now
              </label>
              <div className="flex gap-2">
                <Input
                  id="debt-amount"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  autoFocus
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="text-lg font-semibold tabular-nums"
                />
                <Button type="button" variant="outline" onClick={() => setAmount(String(owes))}>
                  All of it
                </Button>
              </div>
              {valid && (
                <p className="text-sm text-muted-foreground">
                  {after > 0 ? (
                    <>
                      After this they still owe <b className="text-destructive">{formatETB(after)}</b>.
                    </>
                  ) : after < 0 ? (
                    <>
                      All paid. <b className={tones.mint.ink}>{formatETB(-after)}</b> stays on their account as credit.
                    </>
                  ) : (
                    <b className={tones.mint.ink}>All paid.</b>
                  )}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="debt-note" className="text-sm font-medium">
                Note <span className="font-normal text-muted-foreground">(you can skip this)</span>
              </label>
              <Input
                id="debt-note"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Example: paid by bank, Abebe brought it"
              />
            </div>
          </form>
        )}

        <p className="text-xs text-muted-foreground">
          Unpaid orders are marked paid from the oldest, as far as the money goes.
        </p>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!valid || saving}>
            {saving && <Loader2 className="animate-spin" />}
            {creditOnly ? "Use credit" : "Save payment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
