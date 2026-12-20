"use client";
import { t } from "@/lib/i18n";
/* eslint-disable react-hooks/set-state-in-effect -- forms reset when a dialog opens; lists reload when a filter changes */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import { BanknoteIcon, HistoryIcon, PackageCheckIcon, ReceiptTextIcon, TrendingDownIcon, TrendingUpIcon, WalletIcon } from "@/components/icons";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { DOC_WORDS, eventTone, eventWord, toneOf } from "@/components/buying/buying-theme";
import { BackToBuying, EmptyCard, Letter, LoadingCards, dayText, qtyText, todayStr } from "@/components/buying/buying-ui";
import { Buying } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Show = "steps" | "suppliers" | "items";
type Ev = { id: string; doc_type: string; doc_id: string; code: string; order_id?: string | null; supplier_id?: string | null; action: string; note: string | null; at: string; by: string | null };
type Report = {
  totals: { received: number; billed: number; paid: number; owed_now: number };
  suppliers: { id: string; name: string; received: number; billed: number; paid: number }[];
  items: { name: string; unit: string | null; qty: number; spent: number; avg_price: number; min_price: number; max_price: number; first_price: number; last_price: number; price_change: number; suppliers: string[] }[];
};

const monthStart = () => `${todayStr().slice(0, 8)}01`;

function linkOf(e: Ev) {
  if (e.doc_type === "request") return `/dashboard/buying/requests/${e.doc_id}`;
  if (e.doc_type === "supplier") return `/dashboard/buying/suppliers/${e.doc_id}`;
  if (e.doc_type === "payment" && e.supplier_id) return `/dashboard/buying/suppliers/${e.supplier_id}`;
  if (e.doc_type === "return") return `/dashboard/buying/returns?open=${e.doc_id}`;
  if (e.order_id) return `/dashboard/buying/orders/${e.order_id}`;
  return null;
}

export default function HistoryPage() {
  const [show, setShow] = useState<Show>("steps");
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayStr());
  const [events, setEvents] = useState<Ev[] | null>(null);
  const [report, setReport] = useState<Report | null>(null);

  useEffect(() => {
    let live = true;
    setEvents(null);
    setReport(null);
    Buying.history({ from, to })
      .then((d: { events: Ev[] }) => live && setEvents(d.events))
      .catch((e) => live && toast.error(friendlyError(e)));
    Buying.reports({ from, to })
      .then((d: Report) => live && setReport(d))
      .catch((e) => live && toast.error(friendlyError(e)));
    return () => {
      live = false;
    };
  }, [from, to]);

  const byDay = useMemo(() => {
    const m = new Map<string, Ev[]>();
    for (const e of events ?? []) {
      const d = new Date(e.at);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return [...m.entries()];
  }, [events]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 pt-2">
      <BackToBuying />
      <PageHeader title="History & reports" description="Every step, who did it, and what you bought." />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Segmented<Show>
          aria-label="Show"
          value={show}
          onChange={setShow}
          options={[
            { value: "steps", label: "Every step" },
            { value: "suppliers", label: "By supplier" },
            { value: "items", label: "By item & price" },
          ]}
        />
        <div className="flex items-end gap-2">
          <label className="space-y-1 text-sm font-medium">
            From
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value || monthStart())} className="w-40" />
          </label>
          <label className="space-y-1 text-sm font-medium">
            To
            <Input type="date" value={to} min={from} max={todayStr()} onChange={(e) => setTo(e.target.value || todayStr())} className="w-40" />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StoreStat label="Goods came in" value={report ? formatETB(report.totals.received) : "…"} icon={PackageCheckIcon} tone={tones.mint} />
        <StoreStat label="Bills" value={report ? formatETB(report.totals.billed) : "…"} icon={ReceiptTextIcon} tone={tones.sun} />
        <StoreStat label="Paid" value={report ? formatETB(report.totals.paid) : "…"} icon={BanknoteIcon} tone={tones.sea} />
        <StoreStat label="We owe now" value={report ? formatETB(report.totals.owed_now) : "…"} icon={WalletIcon} tone={tones.rose} />
      </div>

      {show === "steps" &&
        (events === null ? (
          <LoadingCards />
        ) : events.length === 0 ? (
          <EmptyCard icon={HistoryIcon} tone={tones.lilac} title="Nothing happened in these days." />
        ) : (
          <div className="space-y-6">
            {byDay.map(([day, list]) => (
              <section key={day} className="space-y-2">
                <h2 className="text-sm font-semibold text-muted-foreground">{dayText(day)}</h2>
                <ul className="space-y-2">
                  {list.map((e) => {
                    const tone = eventTone(e.action);
                    const href = linkOf(e);
                    const body = (
                      <>
                        <span className={cn("mt-1 size-3 shrink-0 rounded-full", tone.bold)} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm">
                            <span className="font-semibold">{eventWord(e.action)}</span>
                            <span className="text-muted-foreground">
                              {" "}
                              · {DOC_WORDS[e.doc_type] ?? e.doc_type} {e.code}
                              {e.by ? ` · ${e.by}` : ""}
                            </span>
                          </p>
                          {e.note && <p className="mt-0.5 text-sm break-words text-muted-foreground">{e.note}</p>}
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {new Date(e.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </>
                    );
                    return (
                      <li key={e.id}>
                        {href ? (
                          <Link href={href} className="flex gap-3 rounded-2xl bg-card p-3.5 shadow-soft hover:shadow-pop">
                            {body}
                          </Link>
                        ) : (
                          <div className="flex gap-3 rounded-2xl bg-card p-3.5 shadow-soft">{body}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        ))}

      {show === "suppliers" &&
        (report === null ? (
          <LoadingCards />
        ) : report.suppliers.length === 0 ? (
          <EmptyCard title="No buying in these days." tone={tones.ocean} />
        ) : (
          <ul className="space-y-2.5">
            {report.suppliers.map((s) => {
              const max = Math.max(...report.suppliers.map((x) => x.received), 1);
              return (
                <li key={s.id}>
                  <Link href={`/dashboard/buying/suppliers/${s.id}`} className="block space-y-2 rounded-card bg-card p-4 shadow-soft hover:shadow-pop">
                    <div className="flex items-center gap-3">
                      <Letter text={s.name} tone={toneOf(s.id)} className="size-10 text-base" />
                      <p className="min-w-0 flex-1 truncate font-semibold">{s.name}</p>
                      <p className="text-lg font-semibold tabular-nums">{formatETB(s.received)}</p>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className={cn("h-full rounded-full", toneOf(s.id).bold)} style={{ width: `${(s.received / max) * 100}%` }} />
                    </div>
                    <p className="text-xs text-muted-foreground">{t("Bills {amount} · paid {amount2}", { amount: formatETB(s.billed), amount2: formatETB(s.paid) })}</p>
                  </Link>
                </li>
              );
            })}
          </ul>
        ))}

      {show === "items" &&
        (report === null ? (
          <LoadingCards />
        ) : report.items.length === 0 ? (
          <EmptyCard title="No goods came in these days." tone={tones.mint} />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {report.items.map((i) => {
              const up = i.price_change > 0.009;
              const down = i.price_change < -0.009;
              return (
                <article key={`${i.name}-${i.unit}`} className="space-y-3 rounded-card bg-card p-5 shadow-soft">
                  <div className="flex items-center gap-3">
                    <Letter text={i.name} tone={toneOf(i.name)} className="size-10 text-base" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{i.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {qtyText(i.qty)} {i.unit} · {i.suppliers.join(", ")}
                      </p>
                    </div>
                    <p className="font-semibold tabular-nums">{formatETB(i.spent)}</p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-2xl bg-muted/50 px-2 py-2.5">
                      <p className="text-xs text-muted-foreground">Average</p>
                      <p className="text-sm font-semibold tabular-nums">{formatETB(i.avg_price)}</p>
                    </div>
                    <div className="rounded-2xl bg-muted/50 px-2 py-2.5">
                      <p className="text-xs text-muted-foreground">Lowest · highest</p>
                      <p className="text-sm font-semibold tabular-nums">
                        {qtyText(i.min_price)} · {qtyText(i.max_price)}
                      </p>
                    </div>
                    <div className={cn("rounded-2xl px-2 py-2.5", up ? tones.rose.tile : down ? tones.mint.tile : "bg-muted/50")}>
                      <p className="text-xs text-muted-foreground">Last price</p>
                      <p className={cn("inline-flex items-center gap-1 text-sm font-semibold tabular-nums", up ? tones.rose.ink : down ? tones.mint.ink : "")}>
                        {up && <TrendingUpIcon className="size-3.5" />}
                        {down && <TrendingDownIcon className="size-3.5" />}
                        {formatETB(i.last_price)}
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">{t("Price for 1 {unit}, VAT inside.", { unit: i.unit })}</p>
                </article>
              );
            })}
          </div>
        ))}
    </div>
  );
}
