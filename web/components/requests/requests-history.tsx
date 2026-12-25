"use client";

import { useMemo, useState } from "react";

import { t } from "@/lib/i18n";
import { ArrowRightIcon, CheckIcon, ChevronDownIcon, ClockIcon, Undo2Icon, XIcon } from "@/components/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/segmented";
import { DateFilterBar, isoDay, todayIso, type DateRange } from "@/components/date-filter-bar";
import { type StoreRequest } from "@/lib/resources";
import { cn } from "@/lib/utils";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import { toneFor } from "@/components/store/store-theme";
import { EmptyBox, kindInfo, statusInfo } from "./request-card";
import { PrintButton } from "./print-button";
import { usePlaceTones, useRequestList } from "./requests-list";
import { amountText } from "./stepper";

// History & report: one calm list, by day. Tap a request to see each step
// it went through, who did it and when. Look only: the buttons live on the
// pages where the work is done.

type KindPick = "all" | "item" | "purchase";
type StatePick = "all" | "done" | "open" | "back";

const FINISHED = new Set(["done", "received"]);

const stateOf = (r: StoreRequest): Exclude<StatePick, "all"> | "cancelled" =>
  FINISHED.has(r.status) ? "done" : r.status === "cancelled" ? "cancelled" : r.status === "sent_back" ? "back" : "open";

const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "";

const dayAndTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

/** "Today", "Yesterday" or "Mon, 21 Dec". */
function dayTitle(day: string) {
  const today = todayIso();
  const y = new Date(`${today}T12:00:00`);
  y.setDate(y.getDate() - 1);
  if (day === today) return t("Today");
  if (day === isoDay(y)) return t("Yesterday");
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

// ── the steps of one request ─────────────────────────────────────────────

type Step = { label: string; who?: string | null; at?: string | null; state: "done" | "now" | "later" | "bad"; note?: string | null; x?: boolean };

/** Each step a request goes through, in order, marked done / now / later. */
function stepsOf(r: StoreRequest): Step[] {
  const all = FINISHED.has(r.status);
  const fromName = r.from?.name ?? t("the other store");
  const raw: { done: string; wait: string; who?: string | null; at?: string | null; ok: boolean }[] =
    r.kind === "item"
      ? [
          {
            done: t("{store} said OK", { store: fromName }),
            wait: t("Waiting for {store}", { store: fromName }),
            who: r.store_ok_by_name,
            at: r.store_ok_at,
            ok: all || !!r.store_ok_by_name,
          },
          {
            done: t("Owner said OK · items moved"),
            wait: t("Waiting for the owner"),
            who: r.owner_ok_by_name,
            at: r.owner_ok_at,
            ok: all,
          },
        ]
      : r.direct
        ? [
            {
              done: t("Owner said OK · in the store"),
              wait: t("Waiting for the owner"),
              who: r.owner_ok_by_name,
              at: r.owner_ok_at,
              ok: all,
            },
          ]
        : [
          {
            done: t("Owner said OK"),
            wait: t("Waiting for the owner"),
            who: r.owner_ok_by_name,
            at: r.owner_ok_at,
            ok: all || !!r.owner_ok_by_name,
          },
          {
            done: t("Bought"),
            wait: t("Waiting to be bought"),
            who: r.bought_by_name,
            at: r.bought_at,
            ok: all || (!!r.bought_by_name && !(r.status === "approved" && r.back_note)),
          },
          // Workflow A: the owner checks what was spent before the F&B step.
          ...(r.flow_a
            ? [
                {
                  done: t("Owner checked the buying"),
                  wait: t("Waiting for the owner"),
                  who: r.buy_ok_by_name,
                  at: r.buy_ok_at,
                  ok: all || r.status === "checking" || r.status === "final_check",
                },
              ]
            : []),
          ...(r.fb_check
            ? [
                {
                  done: t("F&B manager checked"),
                  wait: t("Waiting for the F&B check"),
                  who: r.checked_by_name,
                  at: r.checked_at,
                  ok: all || r.status === "final_check",
                },
                {
                  done: t("Owner's final OK · in the store"),
                  wait: t("Waiting for the owner's final OK"),
                  who: r.received_by_name,
                  at: r.received_at,
                  ok: all,
                },
              ]
            : [
                {
                  done: t("Received · in the store"),
                  wait: t("Waiting to be received"),
                  who: r.received_by_name,
                  at: r.received_at,
                  ok: all,
                },
              ]),
        ];

  const steps: Step[] = [
    { label: t("Asked"), who: r.requested_by_name, at: r.created_at, state: "done", note: r.note },
  ];
  let reachedNow = false;
  for (const s of raw) {
    if (s.ok) {
      steps.push({ label: s.done, who: s.who, at: s.at, state: "done" });
      continue;
    }
    if (!reachedNow) {
      reachedNow = true;
      if (r.status === "cancelled") {
        steps.push({ label: t("Cancelled"), at: r.updated_at, state: "bad", x: true });
        break;
      }
      if (r.status === "sent_back" || (r.status === "approved" && r.back_note)) {
        steps.push({ label: t("Sent back"), who: r.sent_back_by_name, at: r.updated_at, state: "bad", note: r.back_note });
      }
      steps.push({ label: s.wait, state: "now" });
      continue;
    }
    steps.push({ label: s.done, state: "later" });
  }
  return steps;
}

function StepDot({ state, x }: { state: Step["state"]; x?: boolean }) {
  const look = {
    done: "bg-[#13875c] text-white",
    now: "bg-[#fdf1d6] text-[#a46800] ring-2 ring-[#e9b949]",
    later: "bg-muted text-muted-foreground/60",
    bad: "bg-[#fdebef] text-[#c23a5b]",
  }[state];
  const Icon = state === "done" ? CheckIcon : state === "now" ? ClockIcon : state === "bad" ? (x ? XIcon : Undo2Icon) : null;
  return (
    <span className={cn("relative z-10 grid size-8 shrink-0 place-items-center rounded-full", look)}>
      {Icon ? <Icon className="size-4" /> : <span className="size-2 rounded-full bg-current" />}
    </span>
  );
}

/** The steps, top to bottom, joined by a thin line. */
function Steps({ r }: { r: StoreRequest }) {
  const steps = stepsOf(r);
  return (
    <ol className="space-y-0">
      {steps.map((s, i) => (
        <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
          {i < steps.length - 1 && <span aria-hidden className="absolute top-8 bottom-0 left-4 w-0.5 -translate-x-1/2 bg-border" />}
          <StepDot state={s.state} x={s.x} />
          <div className="min-w-0 flex-1 pt-1">
            <p
              className={cn(
                "text-base leading-snug font-semibold",
                s.state === "later" && "font-medium text-muted-foreground",
                s.state === "now" && "text-[#a46800]",
                s.state === "bad" && "text-[#c23a5b]",
              )}>
              {s.label}
            </p>
            {(s.who || s.at) && (
              <p className="text-sm text-muted-foreground">
                {[s.who, dayAndTime(s.at ?? null)].filter(Boolean).join(" · ")}
              </p>
            )}
            {s.note && <p className="mt-1 rounded-xl bg-muted/60 px-3 py-2 text-sm text-foreground">“{s.note}”</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

// ── one row ──────────────────────────────────────────────────────────────

/** A big round mark anyone can read at a glance: done, waiting, sent back, cancelled. */
function StateMark({ r }: { r: StoreRequest }) {
  const st = stateOf(r);
  const look = {
    done: { cls: "bg-[#13875c] text-white", Icon: CheckIcon },
    open: { cls: "bg-[#f5b324] text-white", Icon: ClockIcon },
    back: { cls: "bg-[#d94a6b] text-white", Icon: Undo2Icon },
    cancelled: { cls: "bg-muted text-muted-foreground", Icon: XIcon },
  }[st];
  return (
    <span className={cn("grid size-12 shrink-0 place-items-center rounded-full", look.cls)}>
      <look.Icon className="size-6" />
    </span>
  );
}

function StoreName({ place, tone }: { place: { id: string; name: string | null }; tone?: Tone }) {
  const tn = tone ?? toneFor(place.id);
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-semibold", tn.ink)}>
      <span className={cn("size-2 rounded-full", tn.dot)} />
      {place.name ?? t("Store")}
    </span>
  );
}

function HistoryRow({ r, open, onToggle, placeTone }: { r: StoreRequest; open: boolean; onToggle: () => void; placeTone: Record<string, Tone> }) {
  const k = kindInfo[r.kind];
  const s = statusInfo(r);
  const first = r.items.slice(0, 2).map((l) => `${l.name} ${amountText(l.quantity, l)}`);
  const more = r.items.length - first.length;

  return (
    <li className="overflow-hidden rounded-card bg-card shadow-soft">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-start gap-3 px-4 py-4 text-left outline-none focus-visible:ring-4 focus-visible:ring-ring sm:px-5">
        <StateMark r={r} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-1.5 text-base font-semibold text-foreground">
              <k.icon className={cn("size-4", k.tone.ink)} />
              {k.title}
            </span>
            <span className="text-sm text-muted-foreground">#{r.number}</span>
            <span className="text-sm text-muted-foreground">· {time(r.created_at)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            {r.kind === "item" && r.from && (
              <>
                <StoreName place={r.from} tone={placeTone[r.from.id]} />
                <ArrowRightIcon className="size-3.5 text-muted-foreground" />
              </>
            )}
            {r.kind === "purchase" && <span className="text-muted-foreground">{t("For")}</span>}
            {r.to && <StoreName place={r.to} tone={placeTone[r.to.id]} />}
          </div>
          <p className="truncate text-sm text-muted-foreground">
            {first.join(" · ")}
            {more > 0 && ` · ${t("+{n} more", { n: more })}`}
          </p>
          <span className={cn("mt-1 inline-block rounded-full px-3 py-1 text-xs font-semibold", s.pill)}>{s.label}</span>
        </div>
        <ChevronDownIcon className={cn("mt-3 size-5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="grid gap-5 border-t border-border/60 px-4 py-4 sm:px-5 md:grid-cols-2">
          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-muted-foreground">{t("What happened")}</h3>
            <Steps r={r} />
          </section>
          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-muted-foreground">{t("Items")}</h3>
            <ul className="divide-y divide-border/60 rounded-2xl bg-muted/40">
              {r.items.map((l, i) => (
                <li key={l.id ?? i} className="flex items-center gap-3 px-4 py-2.5 text-base">
                  <span className="min-w-0 flex-1 font-medium text-foreground">
                    {l.name}
                    {l.asked_quantity != null && l.asked_quantity !== l.quantity && (
                      <span className="block text-xs font-semibold text-[#a46800] tabular-nums">
                        {t("Asked for {amount}", { amount: amountText(l.asked_quantity, l) })}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-bold tabular-nums">{amountText(l.quantity, l)}</span>
                </li>
              ))}
            </ul>
            {r.bought_note && (
              <p className="text-sm text-muted-foreground">
                {t("Bought")}: “{r.bought_note}”
              </p>
            )}
            <PrintButton ask={{ request_ids: [r.id] }} className="h-11 px-5 text-base" />
          </section>
        </div>
      )}
    </li>
  );
}

// ── the page part ────────────────────────────────────────────────────────

function CountTile({
  label,
  value,
  tone,
  on,
  onClick,
}: {
  label: string;
  value: number | string;
  tone: Tone;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "flex flex-col items-start gap-1 rounded-card px-4 py-3 text-left shadow-soft transition outline-none focus-visible:ring-4 focus-visible:ring-ring",
        tone.tile,
        on ? "ring-2 ring-current " + tone.ink : "opacity-90 hover:opacity-100",
      )}>
      <span className={cn("text-3xl font-bold tabular-nums", tone.ink)}>{value}</span>
      <span className="text-sm font-semibold text-foreground">{label}</span>
    </button>
  );
}

export function RequestsHistory() {
  const { rows } = useRequestList("all");
  const placeTone = usePlaceTones();
  const [range, setRange] = useState<DateRange>({});
  const [kind, setKind] = useState<KindPick>("all");
  const [pick, setPick] = useState<StatePick>("all");
  const [openId, setOpenId] = useState<string | null>(null);

  // In the chosen days and kind.
  const inTime = useMemo(
    () =>
      (rows ?? []).filter((r) => {
        const day = isoDay(new Date(r.created_at));
        return (!range.from || day >= range.from) && (!range.to || day <= range.to) && (kind === "all" || r.kind === kind);
      }),
    [rows, range, kind],
  );
  const count = (s: StatePick) => inTime.filter((r) => s === "all" || stateOf(r) === s).length;
  const shown = inTime.filter((r) => pick === "all" || stateOf(r) === pick);

  // Newest first, one group per day.
  const days = useMemo(() => {
    const map = new Map<string, StoreRequest[]>();
    for (const r of [...shown].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
      const d = isoDay(new Date(r.created_at));
      map.set(d, [...(map.get(d) ?? []), r]);
    }
    return [...map.entries()];
  }, [shown]);

  const n = (s: StatePick) => (rows ? count(s) : "…");

  return (
    <div className="space-y-5">
      <DateFilterBar inline defaultPreset="week" onChange={setRange} />

      <Segmented<KindPick>
        aria-label={t("Kind")}
        value={kind}
        onChange={setKind}
        options={[
          { value: "all", label: t("All") },
          { value: "item", label: t("Item requests") },
          { value: "purchase", label: t("Purchase requests") },
        ]}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <CountTile label={t("All")} value={n("all")} tone={tones.sky} on={pick === "all"} onClick={() => setPick("all")} />
        <CountTile label={t("Finished")} value={n("done")} tone={tones.mint} on={pick === "done"} onClick={() => setPick("done")} />
        <CountTile label={t("Still waiting")} value={n("open")} tone={tones.sun} on={pick === "open"} onClick={() => setPick("open")} />
        <CountTile label={t("Sent back")} value={n("back")} tone={tones.rose} on={pick === "back"} onClick={() => setPick("back")} />
      </div>

      {rows === null ? (
        <div className="space-y-3">
          <Skeleton className="h-28 rounded-card" />
          <Skeleton className="h-28 rounded-card" />
        </div>
      ) : days.length === 0 ? (
        <EmptyBox text={t("No requests in this time.")} />
      ) : (
        <div className="space-y-6">
          {/* What is on the screen now, on one paper. */}
          <PrintButton
            ask={{ request_ids: days.flatMap(([, list]) => list.map((r) => r.id)), list: true }}
            label="Print list"
            className="h-12 px-6 text-base"
          />
          {days.map(([day, list]) => (
            <section key={day} className="space-y-3">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
                {dayTitle(day)}
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm text-muted-foreground tabular-nums">{list.length}</span>
              </h2>
              <ul className="space-y-3">
                {list.map((r) => (
                  <HistoryRow
                    key={r.id}
                    r={r}
                    placeTone={placeTone}
                    open={openId === r.id}
                    onToggle={() => setOpenId((o) => (o === r.id ? null : r.id))}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
