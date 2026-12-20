"use client";

import { t } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import {
  BanknoteIcon,
  CheckCircle2Icon,
  PhoneIcon,
  PlusIcon,
  UsersIcon,
  WalletIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import {
  AddDebtDialog,
  Avatar,
  LATE_DAYS,
  PaymentDialog,
  PersonSheet,
  daysAgo,
  daysSince,
  telLink,
  type DebtPerson,
} from "@/components/debts/debts-ui";
import { Debts } from "@/lib/resources";
import { getUser } from "@/lib/auth";
import { isAllAccessRole } from "@/lib/permissions";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { useIsClient } from "@/hooks/use-is-client";

// Debts (እዳ): people who take food or drinks now and pay later.

type ListData = {
  people: DebtPerson[];
  totals: { owed: number; people_owing: number; paid_since: number; took_since: number };
};

type Show = "owe" | "paid" | "all";

type Who = { id: string; name: string; owes: number };

function monthStartIso() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
}

export default function DebtsPage() {
  const isClient = useIsClient();
  const isOwner = isClient && isAllAccessRole(getUser()?.role);

  const [data, setData] = useState<ListData | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [show, setShow] = useState<Show>("owe");
  const [search, setSearch] = useState("");

  const [sheetId, setSheetId] = useState<string | null>(null);
  // Add debt: open with nobody picked (null) or for one person.
  const [adding, setAdding] = useState<{ person: DebtPerson | null } | null>(null);
  const [paying, setPaying] = useState<Who | null>(null);

  useEffect(() => {
    if (!isOwner) return;
    let live = true;
    Debts.list(monthStartIso())
      .then((d: ListData) => {
        if (!live) return;
        setData(d);
        setFailed(false);
      })
      .catch((e) => {
        if (!live) return;
        toast.error(friendlyError(e, "Couldn't load debts. Please try again."));
        setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [isOwner, reload]);

  const refresh = () => setReload((n) => n + 1);

  const counts = useMemo(() => {
    const people = data?.people ?? [];
    return { owe: people.filter((p) => p.owes > 0).length, paid: people.filter((p) => p.owes <= 0).length, all: people.length };
  }, [data]);

  const list = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.people ?? []).filter((p) => {
      if (show === "owe" && !(p.owes > 0)) return false;
      if (show === "paid" && p.owes > 0) return false;
      if (!term) return true;
      return `${p.name} ${p.phone ?? ""} ${p.note ?? ""}`.toLowerCase().includes(term);
    });
  }, [data, show, search]);

  const late = useMemo(
    () => (data?.people ?? []).filter((p) => p.owes > 0 && (daysSince(p.owing_since) ?? 0) >= LATE_DAYS).length,
    [data],
  );

  const byId = (id: string) => data?.people.find((p) => p.id === id) ?? null;

  if (isClient && !isOwner) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 pt-2">
        <PageHeader title="Debts" />
        <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">
          Only the owner can see debts.
        </p>
      </div>
    );
  }

  const totals = data?.totals;
  // Another dialog is on top: hide the person panel until it closes.
  const sheetShown = adding || paying ? null : sheetId;

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <PageHeader
        title="Debts"
        description="People who take now and pay later."
        action={
          <>
            <SearchInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or phone"
              wrapperClassName="sm:w-60"
            />
            <Button onClick={() => setAdding({ person: null })} disabled={!data}>
              <PlusIcon /> Add debt
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        <StoreStat label="Owed to you" value={totals ? formatETB(totals.owed) : "…"} icon={WalletIcon} tone={tones.rose} />
        <StoreStat
          label={late > 0 ? `People who owe · ${late} late` : "People who owe"}
          value={totals ? totals.people_owing : "…"}
          icon={UsersIcon}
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
        aria-label="Which people"
        value={show}
        onChange={setShow}
        options={[
          { value: "owe", label: `They owe${data ? ` (${counts.owe})` : ""}` },
          { value: "paid", label: `Paid up${data ? ` (${counts.paid})` : ""}` },
          { value: "all", label: `Everyone${data ? ` (${counts.all})` : ""}` },
        ]}
      />

      <div className="space-y-3">
        {failed && !data ? (
          <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-12 text-center shadow-soft">
            <p className="font-semibold">Couldn&apos;t load debts.</p>
            <Button variant="outline" onClick={refresh}>
              Try again
            </Button>
          </div>
        ) : !data ? (
          [...Array(3)].map((_, i) => <Skeleton key={i} className="h-28 rounded-card" />)
        ) : list.length === 0 ? (
          <EmptyState
            show={show}
            searching={search.trim() !== ""}
            nobodyYet={data.people.length === 0}
            onAdd={() => setAdding({ person: null })}
          />
        ) : (
          list.map((p) => (
            <PersonCard
              key={p.id}
              person={p}
              onOpen={() => setSheetId(p.id)}
              onTook={() => setAdding({ person: p })}
              onPaid={() => setPaying({ id: p.id, name: p.name, owes: p.owes })}
            />
          ))
        )}
      </div>

      <PersonSheet
        personId={sheetShown}
        reloadKey={reload}
        onClose={() => setSheetId(null)}
        onChanged={refresh}
        onTook={(w) =>
          setAdding({
            person: byId(w.id) ?? {
              ...w,
              phone: null,
              note: null,
              is_active: true,
              owing_since: null,
              last_debt_at: null,
              last_payment_at: null,
              paid_since: 0,
              took_since: 0,
              entries: 0,
            },
          })
        }
        onPaid={(w) => setPaying(w)}
      />

      {adding && (
        <AddDebtDialog
          // Drawn fresh each time, so it starts empty.
          key={adding.person?.id ?? "new"}
          open
          people={data?.people ?? []}
          startWith={adding.person}
          onClose={() => setAdding(null)}
          onSaved={() => {
            setAdding(null);
            refresh();
          }}
        />
      )}

      <PaymentDialog
        key={paying?.id ?? "closed"}
        person={paying}
        onClose={() => setPaying(null)}
        onSaved={() => {
          setPaying(null);
          refresh();
        }}
      />
    </div>
  );
}

function EmptyState({
  show,
  searching,
  nobodyYet,
  onAdd,
}: {
  show: Show;
  searching: boolean;
  nobodyYet: boolean;
  onAdd: () => void;
}) {
  const [title, text] = searching
    ? ["Nobody matches.", "Try another name or phone number."]
    : nobodyYet
      ? ["No debts yet.", "When someone takes now and pays later, add it here. You'll always know who owes what."]
      : show === "owe"
        ? ["Nobody owes you money.", "Everyone has paid back. Well done!"]
        : show === "paid"
          ? ["Nobody has paid everything back yet.", "People who owe nothing show here."]
          : ["Nobody here yet.", "Add a debt to start."];
  return (
    <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-14 text-center shadow-soft">
      <span className={cn("grid size-14 place-items-center rounded-full", tones.mint.tile, tones.mint.ink)}>
        <CheckCircle2Icon className="size-7" />
      </span>
      <p className="text-lg font-semibold">{title}</p>
      <p className="max-w-sm text-sm text-muted-foreground">{text}</p>
      {!searching && (nobodyYet || show !== "paid") && (
        <Button onClick={onAdd}>
          <PlusIcon /> Add debt
        </Button>
      )}
    </div>
  );
}

function PersonCard({
  person: p,
  onOpen,
  onTook,
  onPaid,
}: {
  person: DebtPerson;
  onOpen: () => void;
  onTook: () => void;
  onPaid: () => void;
}) {
  const owes = p.owes > 0;
  const days = daysSince(p.owing_since);
  const isLate = owes && days != null && days >= LATE_DAYS;
  const since = daysAgo(p.owing_since);
  const lastPaid = daysAgo(p.last_payment_at);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onOpen();
        }
      }}
      className="flex cursor-pointer flex-col gap-4 rounded-card bg-card p-5 shadow-soft transition-[transform,box-shadow] duration-200 outline-none hover:shadow-pop focus-visible:ring-4 focus-visible:ring-ring motion-safe:hover:-translate-y-px sm:flex-row sm:items-center sm:gap-5">
      <div className="flex min-w-0 flex-1 items-start gap-4">
        <Avatar id={p.id} name={p.name} />
        <div className="min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-base font-semibold">
            <span className="truncate">{p.name}</span>
            {isLate && (
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", tones.peach.tile, tones.peach.ink)}>
                Late
              </span>
            )}
          </p>
          {p.phone && <p className="truncate text-sm text-muted-foreground">{p.phone}</p>}
          <p className="text-sm text-muted-foreground">
            {owes ? (since ? `Owes since ${since}` : "Owes money") : "Owes nothing"}
            {" · "}
            {lastPaid ? `last paid ${lastPaid}` : "no payment yet"}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <div className="text-left sm:min-w-28 sm:text-right">
          {owes ? (
            <>
              <p className="text-xs font-semibold text-destructive">Owes</p>
              <p className="text-2xl leading-tight font-semibold text-destructive tabular-nums">{formatETB(p.owes)}</p>
            </>
          ) : (
            <p className={cn("text-sm font-semibold", tones.mint.ink)}>All paid</p>
          )}
        </div>
        {/* Buttons here don't open the person panel. */}
        <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {p.phone && (
            <Button variant="ghost" size="icon" asChild title={t("Call {phone}", { phone: p.phone })}>
              <a href={telLink(p.phone)} aria-label={t("Call {name}", { name: p.name })}>
                <PhoneIcon />
              </a>
            </Button>
          )}
          <Button variant="outline" onClick={onTook} title="They took more">
            <PlusIcon /> Took
          </Button>
          {owes && <Button onClick={onPaid}>Paid</Button>}
        </div>
      </div>
    </div>
  );
}
