"use client";
import { t } from "@/lib/i18n";
/* eslint-disable react-hooks/set-state-in-effect -- forms reset when a dialog opens; lists reload when a filter changes */

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import { ArrowRightIcon, ClipboardListIcon, Loader2, PlusIcon, SettingsIcon, SparklesIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { tones } from "@/components/layout/sidebar/nav-data";
import { SECTIONS, REQUEST_STATUS, type BuyingSection } from "@/components/buying/buying-theme";
import { DecisionNote, EmptyCard, Field, Letter, MoneyInput, StatusPill, dayText, plural, useBuyingMe } from "@/components/buying/buying-ui";
import type { BuyingMe, RequestRow } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { getUser } from "@/lib/auth";
import { isAllAccessRole } from "@/lib/permissions";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { useIsClient } from "@/hooks/use-is-client";

// Buying home. Everyone can ask for items; each person also sees the cards
// for the steps that are theirs, with how many things wait for them.

function firstName() {
  const u = getUser() as { full_name?: string; username?: string } | null;
  return (u?.full_name || u?.username || "").trim().split(/\s+/)[0] || "";
}

function countFor(key: string, me: BuyingMe): React.ReactNode {
  const t = me.tasks;
  switch (key) {
    case "approvals":
      return t.to_approve ? plural(t.to_approve, "waiting") : "Nothing waiting";
    case "requests":
      return t.to_order ? `${plural(t.to_order, "approved request")} to order` : undefined;
    case "orders":
      return t.orders_sent_back ? `${plural(t.orders_sent_back, "order")} sent back to fix` : undefined;
    case "receive":
      return t.to_receive ? `${plural(t.to_receive, "order")} to receive` : "Nothing to receive";
    case "suppliers":
      return me.owed && me.owed.owed > 0 ? `We owe ${formatETB(me.owed.owed)}` : undefined;
    case "bills":
      return me.owed && me.owed.late > 0 ? `${formatETB(me.owed.late)} late` : undefined;
    default:
      return undefined;
  }
}

function SectionTile({ s, detail, loud }: { s: BuyingSection; detail?: React.ReactNode; loud?: boolean }) {
  return (
    <Link
      href={s.href}
      className={cn(
        "group relative flex min-h-40 flex-col justify-between overflow-hidden rounded-card p-5 text-white outline-none",
        "shadow-soft transition-[transform,filter] duration-300 ease-out hover:brightness-110 motion-safe:hover:-translate-y-0.5 focus-visible:ring-4 focus-visible:ring-ring",
        s.tone.bold,
      )}>
      <span aria-hidden className="pointer-events-none absolute -top-10 -right-10 size-36 rounded-full bg-white/10" />
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-11 place-items-center rounded-2xl bg-white/20">
          <s.icon className="size-6" />
        </span>
        {loud ? (
          <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-foreground shadow-soft">New</span>
        ) : (
          <ArrowRightIcon className="size-5 opacity-70 transition-transform group-hover:translate-x-1" />
        )}
      </div>
      <div className="space-y-0.5">
        <p className="text-lg leading-tight font-semibold">{s.title}</p>
        <p className="text-sm text-white/85">{detail ?? s.blurb}</p>
      </div>
    </Link>
  );
}

export default function BuyingHomePage() {
  const isClient = useIsClient();
  const [reload, setReload] = useState(0);
  const { me, failed } = useBuyingMe(reload);
  const [mine, setMine] = useState<RequestRow[] | null>(null);
  const [rules, setRules] = useState(false);

  useEffect(() => {
    let live = true;
    Buying.requests({ scope: "mine" })
      .then((r: RequestRow[]) => live && setMine(r))
      .catch((e) => live && toast.error(friendlyError(e)));
    return () => {
      live = false;
    };
  }, [reload]);

  const name = isClient ? firstName() : "";
  const sections = me ? SECTIONS.filter((s) => s.show(me.abilities)) : [];
  const open = (mine ?? []).filter((r) => ["draft", "waiting", "sent_back"].includes(r.status));
  const recent = (mine ?? []).filter((r) => !["draft", "waiting", "sent_back"].includes(r.status)).slice(0, 4);
  const isOwner = isClient && isAllAccessRole(getUser()?.role);

  return (
    <div className="mx-auto max-w-5xl space-y-8 pt-2">
      {/* Hello + the one big action everyone has */}
      <section className={cn("relative overflow-hidden rounded-[28px] p-6 sm:p-8", tones.berry.tile)}>
        <span aria-hidden className="breath pointer-events-none absolute -top-16 -right-10 size-64 rounded-full bg-white/50" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <p className={cn("text-sm font-semibold", tones.berry.ink)}>Buying</p>
            <h1 className="text-[28px] leading-tight font-medium tracking-[-0.02em] text-foreground sm:text-[34px]">
              {name ? t("Hello {name}. What do you need?", { name }) : t("Hello. What do you need?")}
            </h1>
            <p className="max-w-md text-muted-foreground">Tap the items, send. Your manager says yes, or sends it back with a note.</p>
          </div>
          <Button asChild className={cn("h-14 rounded-full px-7 text-base text-white shadow-pop", tones.berry.bold)}>
            <Link href="/dashboard/buying/requests/new">
              <PlusIcon className="size-5" /> Ask for items
            </Link>
          </Button>
        </div>
      </section>

      {failed && !me && (
        <EmptyCard
          title="Couldn't load Buying."
          tone={tones.rose}
          action={
            <Button variant="outline" onClick={() => setReload((n) => n + 1)}>
              Try again
            </Button>
          }
        />
      )}

      {/* My requests */}
      <section className="space-y-3">
        <div className="flex items-end justify-between gap-3">
          <h2 className="text-lg font-semibold">My requests</h2>
          {(mine?.length ?? 0) > 0 && (
            <Link href="/dashboard/buying/requests?scope=mine" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
              See all <ArrowRightIcon className="size-4" />
            </Link>
          )}
        </div>
        {mine === null ? (
          <Skeleton className="h-24 rounded-card" />
        ) : open.length === 0 && recent.length === 0 ? (
          <div className="flex items-center gap-4 rounded-card bg-card p-5 shadow-soft">
            <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl", tones.sky.tile, tones.sky.ink)}>
              <ClipboardListIcon className="size-6" />
            </span>
            <p className="text-muted-foreground">You haven&apos;t asked for anything yet. When you do, you will see here if it is approved.</p>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {[...open, ...recent].map((r) => (
              <MyRequestCard key={r.id} r={r} />
            ))}
          </div>
        )}
      </section>

      {/* The steps that are mine */}
      {me === null && !failed ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="min-h-40 rounded-card" />
          ))}
        </div>
      ) : (
        sections.length > 0 &&
        me && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Your work</h2>
            <nav aria-label="Buying sections" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sections.map((s) => (
                <SectionTile
                  key={s.key}
                  s={s}
                  detail={countFor(s.key, me)}
                  loud={(s.key === "approvals" && me.tasks.to_approve > 0) || (s.key === "receive" && me.tasks.to_receive > 0)}
                />
              ))}
            </nav>
          </section>
        )
      )}

      {isOwner && me && (
        <section className="flex flex-wrap items-center gap-4 rounded-card bg-card p-5 shadow-soft">
          <span className={cn("grid size-11 place-items-center rounded-2xl", tones.lilac.tile, tones.lilac.ink)}>
            <SettingsIcon className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Approval rule</p>
            <p className="text-sm text-muted-foreground">
              {me.settings.approval_limit > 0
                ? `Buy orders up to ${formatETB(me.settings.approval_limit)} go through by themselves. Bigger ones need approval.`
                : "Every buy order needs approval."}{" "}
              Requests from staff always need approval.
            </p>
          </div>
          <Button variant="outline" onClick={() => setRules(true)}>
            Change
          </Button>
        </section>
      )}

      {me && (
        <RulesDialog
          open={rules}
          limit={me.settings.approval_limit}
          onClose={() => setRules(false)}
          onSaved={() => {
            setRules(false);
            setReload((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

function MyRequestCard({ r }: { r: RequestRow }) {
  const look = REQUEST_STATUS[r.status];
  const names = r.items.map((i) => i.name);
  return (
    <Link
      href={r.status === "sent_back" ? `/dashboard/buying/requests/new?edit=${r.id}` : `/dashboard/buying/requests/${r.id}`}
      className="flex flex-col gap-3 rounded-card bg-card p-5 shadow-soft outline-none transition-[transform,box-shadow] hover:shadow-pop focus-visible:ring-4 focus-visible:ring-ring motion-safe:hover:-translate-y-px">
      <div className="flex items-start gap-3">
        <Letter text={names[0] ?? r.code} tone={tones.sky} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{names.slice(0, 3).join(", ") || r.code}</p>
          <p className="text-xs text-muted-foreground">
            {r.code} · {plural(r.items.length, "item")} · {dayText(r.sent_at ?? r.created_at)}
          </p>
        </div>
        <StatusPill look={look} />
      </div>
      {r.status === "sent_back" && (
        <>
          <DecisionNote status={r.status} note={r.decision_note} by={r.decided_by_name} />
          <span className={cn("inline-flex items-center gap-1.5 self-start text-sm font-semibold", tones.peach.ink)}>
            <SparklesIcon className="size-4" /> Fix and send again
          </span>
        </>
      )}
      {r.status === "rejected" && <DecisionNote status={r.status} note={r.decision_note} by={r.decided_by_name} />}
    </Link>
  );
}

function RulesDialog({ open, limit, onClose, onSaved }: { open: boolean; limit: number; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState(limit > 0 ? String(limit) : "");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setValue(limit > 0 ? String(limit) : "");
  }, [open, limit]);
  async function save() {
    setBusy(true);
    try {
      await Buying.saveSettings({ approval_limit: Number(value) || 0 });
      toast.success("Saved");
      onSaved();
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
          <DialogTitle>Approval rule</DialogTitle>
          <DialogDescription>Small buy orders can go through without you. Leave it empty if you want to approve every order.</DialogDescription>
        </DialogHeader>
        <Field label="Orders up to this amount don't need approval" htmlFor="limit">
          <MoneyInput id="limit" big autoFocus value={value} onChange={setValue} />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
