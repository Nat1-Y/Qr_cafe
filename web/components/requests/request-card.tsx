"use client";

import { t } from "@/lib/i18n";
import { useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import {
  ArrowRightIcon,
  CheckIcon,
  Loader2Icon,
  PackageCheckIcon,
  PencilIcon,
  SendIcon,
  ShoppingCartIcon,
  TruckIcon,
  Undo2Icon,
  XIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StoreRequests, type StoreRequest } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import { toneFor } from "@/components/store/store-theme";
import { Stepper } from "./stepper";
import { BuyList, BuySummary, FlowSteps, PriceTable, readyPrices, type PriceDraft } from "./workflow-a";

// ── words and colours ────────────────────────────────────────────────────

export const kindInfo = {
  item: { title: "Item request", icon: TruckIcon, tone: tones.sky },
  purchase: { title: "Purchase request", icon: ShoppingCartIcon, tone: tones.lilac },
} as const;

const pill = {
  wait: "bg-[#fdf1d6] text-[#a46800]",
  back: "bg-[#fdebef] text-[#c23a5b]",
  good: "bg-[#e1f6ee] text-[#17855c]",
  info: "bg-[#e4f1fe] text-[#0b72d0]",
  off: "bg-muted text-muted-foreground",
};

/** Short, plain words for where a request is. */
export function statusInfo(r: StoreRequest): { label: string; pill: string } {
  switch (r.status) {
    case "waiting_store":
      return { label: `Waiting for ${r.from?.name ?? "the other store"}`, pill: pill.wait };
    case "waiting_owner":
      return { label: "Waiting for the owner", pill: pill.wait };
    case "sent_back":
      return { label: "Sent back", pill: pill.back };
    case "approved":
      // The F&B manager sent it back to the purchaser.
      if (r.back_note) return { label: "Sent back · buy again", pill: pill.back };
      if (r.flow_a) return { label: "Approved · being bought", pill: pill.info };
      return { label: "Approved · to buy", pill: pill.info };
    case "bought":
      return { label: "Bought · to receive", pill: pill.info };
    case "buy_check":
      return { label: "Bought · waiting for the owner", pill: pill.wait };
    case "checking":
      return { label: "Waiting for the F&B check", pill: pill.wait };
    case "final_check":
      return { label: "Waiting for the owner's final OK", pill: pill.wait };
    case "received":
      return { label: "Received", pill: pill.good };
    case "done":
      return { label: "Done · items moved", pill: pill.good };
    default:
      return { label: "Cancelled", pill: pill.off };
  }
}

export const dayTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : "";

/** A store name in its own colour. */
function StoreChip({ place, tone }: { place: { id: string; name: string | null }; tone?: Tone }) {
  const t = tone ?? toneFor(place.id);
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold", t.tile, t.ink)}>
      <span className={cn("size-2 rounded-full", t.dot)} />
      {place.name ?? "Store"}
    </span>
  );
}

// ── actions (with their small dialogs) ───────────────────────────────────

type NoteAsk = { id: string; kind: "back" | "bought"; title: string } | null;

/** Approve, send back, cancel, bought, received — each reloads the list after. */
export function useRequestActions(reload: () => Promise<void> | void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<NoteAsk>(null);
  const [note, setNote] = useState("");

  async function run(id: string, job: () => Promise<unknown>, done: string) {
    setBusy(id);
    try {
      await job();
      if (done) toast.success(done);
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  const actions = {
    busy,
    approve: (r: StoreRequest, items?: { id: string; quantity: number }[]) =>
      run(
        r.id,
        async () => {
          // An item request may still wait for the store's final OK (Settings ›
          // Item requests), so the message follows where the request went next.
          const next = await StoreRequests.approve(r.id, items);
          toast.success(
            r.status === "waiting_owner" && r.direct
              ? "Approved. The items are in the store."
              : r.status === "buy_check"
                ? "OK. Sent to the F&B manager."
                : r.status === "checking"
                  ? "Checked. Sent to the owner."
                  : r.status === "final_check"
                    ? "Done. The items are in the store."
                    : next.status === "done"
                      ? "Approved. The items moved."
                      : "Approved",
          );
        },
        "",
      ),
    sendBack: (r: StoreRequest) => {
      setNote("");
      setAsk({ id: r.id, kind: "back", title: `Send back #${r.number}` });
    },
    cancel: (r: StoreRequest) => {
      if (window.confirm(`Cancel request #${r.number}?`)) run(r.id, () => StoreRequests.cancel(r.id), "Request cancelled");
    },
    bought: (r: StoreRequest) => {
      setNote("");
      setAsk({ id: r.id, kind: "bought", title: `Bought #${r.number}` });
    },
    receive: (r: StoreRequest) => run(r.id, () => StoreRequests.receive(r.id), "Received. The items are in the store."),
    /** Workflow A: the owner's prices, then on to the purchaser. */
    approvePrices: (r: StoreRequest, prices: { id: string; unit_price: number }[]) =>
      run(r.id, () => StoreRequests.approvePrices(r.id, prices), "Approved. Sent to the purchaser."),
    /** Workflow A: the purchaser is done ticking. */
    sendToOwner: (r: StoreRequest) => run(r.id, () => StoreRequests.bought(r.id), "Sent to the owner."),
  };

  async function submitNote() {
    if (!ask) return;
    if (ask.kind === "back" && !note.trim()) return toast.error("Write what to change.");
    const { id, kind } = ask;
    setAsk(null);
    if (kind === "back") await run(id, () => StoreRequests.sendBack(id, note.trim()), "Sent back");
    else await run(id, () => StoreRequests.bought(id, note.trim() || undefined), "Marked as bought");
  }

  const dialog = (
    <Dialog open={ask !== null} onOpenChange={(o) => !o && setAsk(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{ask?.title}</DialogTitle>
          <DialogDescription>
            {ask?.kind === "back" ? "Write what to change. They fix it and send it again." : "A note is not needed. Example: where you bought it."}
          </DialogDescription>
        </DialogHeader>
        <Textarea
          autoFocus
          rows={3}
          placeholder={ask?.kind === "back" ? "Example: Make the sugar 5 kg" : "Note (optional)"}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => setAsk(null)}>
            Cancel
          </Button>
          <Button onClick={submitNote}>{ask?.kind === "back" ? "Send back" : "Bought"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { actions, dialog };
}

export type RequestActions = ReturnType<typeof useRequestActions>["actions"];

// ── the card ─────────────────────────────────────────────────────────────

export function RequestCard({
  r,
  actions,
  placeTone,
  editHref,
  showWho = true,
}: {
  r: StoreRequest;
  actions?: RequestActions;
  placeTone?: Record<string, Tone>;
  /** Where "Fix and send again" goes. */
  editHref?: string;
  showWho?: boolean;
}) {
  const k = kindInfo[r.kind];
  const s = statusInfo(r);
  const busy = actions?.busy === r.id;
  const can = r.can;
  const any = can.approve || can.send_back || can.bought || can.receive || (can.edit && editHref) || can.cancel;

  // The giving store's keeper may change the amounts before saying OK. It
  // starts at what was asked, or at what the store has when that is less.
  // The F&B manager does the same with what really came (F&B check).
  const changing = !!actions && can.change_amounts;
  const fbChecking = r.status === "checking";
  const [typed, setTyped] = useState<Record<string, number>>({});

  // Workflow A: the owner types prices; the purchaser ticks; then a money summary.
  const [prices, setPrices] = useState<PriceDraft>({});
  const pricing = !!actions && r.flow_a && can.set_prices;
  const ticking = !!actions && r.flow_a && can.tick;
  const summary = r.flow_a && !!r.money && ["buy_check", "checking", "final_check", "received"].includes(r.status);
  // After the buying, only what was bought is measured and goes in.
  const lines =
    r.flow_a && r.status !== "approved" && r.items.some((l) => l.bought != null) ? r.items.filter((l) => l.bought !== false) : r.items;
  const showLines = !pricing && !ticking && (!summary || r.status === "final_check");
  const amountOf = (l: StoreRequest["items"][number]) =>
    (l.id ? typed[l.id] : undefined) ?? Math.max(0, Math.min(l.quantity, l.in_store ?? l.quantity));

  function approve() {
    if (pricing) {
      const ready = readyPrices(r, prices);
      if (ready) actions?.approvePrices(r, ready);
      return;
    }
    if (!changing) return actions?.approve(r);
    const items = lines.map((l) => ({ id: l.id!, quantity: amountOf(l) }));
    if (!items.some((i) => i.quantity > 0)) return toast.error("Give at least one item, or send the request back.");
    actions?.approve(r, items);
  }

  const steps = [
    r.store_ok_by_name && `OK from ${r.from?.name ?? "store"}: ${r.store_ok_by_name}`,
    r.owner_ok_by_name && `Owner OK: ${r.owner_ok_by_name}`,
    r.bought_by_name && `Bought by ${r.bought_by_name}${r.bought_at ? `, ${dayTime(r.bought_at)}` : ""}`,
    r.buy_ok_by_name && t("Owner checked the buying: {name}", { name: r.buy_ok_by_name }),
    r.checked_by_name && `Checked by F&B: ${r.checked_by_name}${r.checked_at ? `, ${dayTime(r.checked_at)}` : ""}`,
    r.received_by_name && r.fb_check && `Final OK: ${r.received_by_name}${r.received_at ? `, ${dayTime(r.received_at)}` : ""}`,
    r.received_by_name && !r.fb_check && !r.direct && `Received by ${r.received_by_name}${r.received_at ? `, ${dayTime(r.received_at)}` : ""}`,
  ].filter(Boolean) as string[];

  return (
    <article aria-label={`${k.title} ${r.number}`} className="flex flex-col overflow-hidden rounded-card bg-card shadow-soft">
      <header className={cn("flex flex-wrap items-center gap-3 px-5 py-4", k.tone.tile)}>
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-2xl text-white", k.tone.bold)}>
          <k.icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="leading-tight font-semibold text-foreground">
            {k.title} <span className="text-muted-foreground">#{r.number}</span>
          </p>
          {showWho && (
            <p className={cn("truncate text-xs font-medium", k.tone.ink)}>
              Asked by {r.requested_by_name ?? "someone"} · {dayTime(r.created_at)}
            </p>
          )}
        </div>
        <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", s.pill)}>{s.label}</span>
      </header>

      <div className="flex flex-1 flex-col gap-4 p-5">
        {/* from → to */}
        <div className="flex flex-wrap items-center gap-2">
          {r.kind === "item" && r.from && (
            <>
              <StoreChip place={r.from} tone={placeTone?.[r.from.id]} />
              <ArrowRightIcon className="size-4 text-muted-foreground" />
            </>
          )}
          {r.kind === "purchase" && <span className="text-sm text-muted-foreground">For</span>}
          {r.to && <StoreChip place={r.to} tone={placeTone?.[r.to.id]} />}
        </div>

        {r.flow_a && <FlowSteps r={r} />}

        {pricing && <PriceTable r={r} draft={prices} onChange={setPrices} />}
        {ticking && <BuyList r={r} />}
        {summary && <BuySummary r={r} />}
        {summary && r.status === "final_check" && <p className="text-sm font-semibold text-foreground">What F&B measured</p>}

        {/* items */}
        {showLines && changing && (
          <p className="text-sm text-muted-foreground">
            {fbChecking
              ? "Measure what came. If an amount is different, change it, then tap Checked."
              : "You can change the amounts, then approve."}
          </p>
        )}
        {showLines && (
        <ul className="divide-y divide-border/60 rounded-2xl bg-muted/40">
          {lines.map((l, i) => {
            // Asked 20, gives 15: show both.
            const first = fbChecking ? (l.asked_quantity ?? l.quantity) : l.quantity;
            const asked = changing ? (amountOf(l) !== first ? first : null) : (l.asked_quantity ?? null);
            return (
              <li key={l.id ?? i} className={cn("flex items-center gap-3 px-4 py-2.5 text-sm", changing && "flex-wrap justify-end")}>
                <span className={cn("min-w-0 flex-1 font-medium text-foreground", changing ? "basis-full sm:basis-0" : "truncate")}>
                  {l.name}
                  {!l.inventory_item_id && r.kind === "purchase" && r.status !== "received" && (
                    <span className="ml-2 rounded-full bg-[#ecf6df] px-2 py-0.5 text-[11px] font-semibold text-[#4c7f17]">new</span>
                  )}
                  {asked !== null && (
                    <span className="block text-xs font-semibold whitespace-normal text-[#a46800] tabular-nums">
                      {`Asked for ${asked} ${l.unit}`}
                    </span>
                  )}
                </span>
                {/* Only the people who decide get this number */}
                {l.in_store != null && (
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums",
                      l.in_store < (changing ? amountOf(l) : l.quantity) ? pill.back : pill.good,
                    )}>
                    {`Has ${l.in_store} ${l.unit}`}
                  </span>
                )}
                {changing ? (
                  <>
                    <Stepper
                      value={amountOf(l)}
                      max={l.in_store ?? undefined}
                      onChange={(n) => setTyped((all) => ({ ...all, [l.id!]: n }))}
                      tone={k.tone}
                    />
                    <span className="hidden shrink-0 font-medium text-muted-foreground sm:block">{l.unit}</span>
                  </>
                ) : (
                  <span className="shrink-0 font-semibold text-foreground tabular-nums">
                    {l.quantity} <span className="font-medium text-muted-foreground">{l.unit}</span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        )}

        {r.note && <p className="text-sm text-muted-foreground">“{r.note}”</p>}

        {r.back_note && ["sent_back", "approved", "checking"].includes(r.status) && (
          <div className="rounded-2xl bg-[#fdebef] px-4 py-3 text-sm text-[#a3304d]">
            <p className="font-semibold">{r.sent_back_by_name ? t("Sent back by {name}:", { name: r.sent_back_by_name }) : t("Sent back:")}</p>
            <p>{r.back_note}</p>
          </div>
        )}
        {r.bought_note && <p className="text-sm text-muted-foreground">Bought: “{r.bought_note}”</p>}
        {steps.length > 0 && <p className="text-xs text-muted-foreground">{steps.join(" · ")}</p>}
      </div>

      {actions && any && (
        <footer className="flex flex-wrap items-center gap-2 bg-muted/40 px-4 py-3">
          {can.approve && (
            <Button size="sm" className="bg-[#13875c] text-white hover:bg-[#13875c]/90" disabled={busy} onClick={approve}>
              {busy ? <Loader2Icon className="animate-spin" /> : <CheckIcon />}
              {pricing
                ? "Approve · send to purchaser"
                : r.status === "buy_check"
                  ? "OK · send to F&B"
                  : r.status === "checking"
                    ? "Checked"
                    : r.status === "final_check"
                      ? "Final OK"
                      : r.direct && r.status === "waiting_owner"
                        ? "Approve · put in store"
                        : "Approve"}
            </Button>
          )}
          {can.send_back && (
            <Button size="sm" variant="ghost" className="text-[#c23a5b]" disabled={busy} onClick={() => actions.sendBack(r)}>
              <Undo2Icon />
              Send back
            </Button>
          )}
          {can.bought && r.flow_a && (
            <Button size="sm" className="bg-[#6a4fc9] text-white hover:bg-[#6a4fc9]/90" disabled={busy} onClick={() => actions.sendToOwner(r)}>
              {busy ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
              Send to owner
            </Button>
          )}
          {can.bought && !r.flow_a && (
            <Button size="sm" className="bg-[#6a4fc9] text-white hover:bg-[#6a4fc9]/90" disabled={busy} onClick={() => actions.bought(r)}>
              {busy ? <Loader2Icon className="animate-spin" /> : <ShoppingCartIcon />}
              Bought
            </Button>
          )}
          {can.receive && (
            <Button size="sm" className="bg-[#13875c] text-white hover:bg-[#13875c]/90" disabled={busy} onClick={() => actions.receive(r)}>
              {busy ? <Loader2Icon className="animate-spin" /> : <PackageCheckIcon />}
              Received
            </Button>
          )}
          {can.edit && editHref && (
            <Button size="sm" asChild>
              <Link href={editHref}>
                <PencilIcon />
                Fix and send again
              </Link>
            </Button>
          )}
          <span className="flex-1" />
          {can.cancel && (
            <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={busy} onClick={() => actions.cancel(r)}>
              <XIcon />
              Cancel
            </Button>
          )}
        </footer>
      )}
    </article>
  );
}

/** A soft heading over a group of cards. */
export function GroupTitle({ title, count }: { title: string; count?: number }) {
  return (
    <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
      {title}
      {count != null && count > 0 && (
        <span className="rounded-full bg-[#fdf1d6] px-2.5 py-0.5 text-sm text-[#a46800] tabular-nums">{count}</span>
      )}
    </h2>
  );
}

/** Calm empty box. */
export function EmptyBox({ text }: { text: string }) {
  return <div className="rounded-card bg-card px-6 py-10 text-center text-sm text-muted-foreground shadow-soft">{text}</div>;
}
