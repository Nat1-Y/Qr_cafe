"use client";

import { t } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import { ArrowDownIcon, ArrowUpIcon, PencilIcon, PhoneIcon, Undo2Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/segmented";
import { tones } from "@/components/layout/sidebar/nav-data";
import { ORDER_STATUS, toneOf } from "@/components/buying/buying-theme";
import { BackToBuying, EmptyCard, StatusPill, dayText, useBuyingMe } from "@/components/buying/buying-ui";
import { ConfirmDialog, PayDialog, SupplierDialog } from "@/components/buying/buying-dialogs";
import type { OrderRow, Supplier } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Detail = {
  supplier: Supplier;
  balance: { billed: number; paid: number; returned: number; owes: number };
  bills: { id: string; code: string; supplier_invoice_no: string | null; invoice_date: string; due_date: string | null; total: number; paid: number; open: number; late_days: number; order_id: string | null }[];
  statement: { kind: "bill" | "payment" | "return"; id: string; code: string; day: string; amount: number; text: string; owes_after: number; order_id: string | null }[];
  orders: OrderRow[];
};

type Show = "statement" | "bills" | "orders";

export default function SupplierPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useBuyingMe();
  const [d, setD] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);
  const [show, setShow] = useState<Show>("statement");
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [toggling, setToggling] = useState(false);

  const load = useCallback(() => {
    Buying.supplier(id)
      .then(setD)
      .catch((e) => {
        setMissing(true);
        toast.error(friendlyError(e, "Couldn't open this supplier."));
      });
  }, [id]);
  useEffect(load, [load]);

  if (missing) return <EmptyCard title="We couldn't find this supplier." tone={tones.rose} action={<BackToBuying />} />;
  if (!d) return <Skeleton className="mx-auto h-96 max-w-4xl rounded-card" />;

  const s = d.supplier;
  const b = d.balance;
  const tone = toneOf(s.id);
  const late = d.bills.filter((x) => x.late_days > 0 && x.open > 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <BackToBuying href="/dashboard/buying/suppliers" label="Suppliers" />

      <section className={cn("relative overflow-hidden rounded-[28px] p-6 text-white", tone.bold)}>
        <span aria-hidden className="pointer-events-none absolute -top-12 -right-12 size-48 rounded-full bg-white/10" />
        <div className="relative flex flex-wrap items-start gap-4">
          <span className="grid size-14 place-items-center rounded-2xl bg-white/20 text-2xl font-semibold uppercase">{s.name.charAt(0)}</span>
          <div className="min-w-0 flex-1">
            <h1 className="text-[26px] leading-tight font-medium">{s.name}</h1>
            <p className="text-sm text-white/85">
              {[s.what_they_sell, s.contact_person, s.credit_days ? `pay in ${s.credit_days} days` : "pay at once", s.is_active ? null : "turned off"].filter(Boolean).join(" · ")}
            </p>
            <p className="mt-1 text-sm text-white/85">{[s.tin && `TIN ${s.tin}`, s.bank_account, s.address].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="flex gap-1.5">
            {s.phone && (
              <Button variant="secondary" size="sm" asChild>
                <a href={`tel:${s.phone}`}>
                  <PhoneIcon /> {s.phone}
                </a>
              </Button>
            )}
            {me?.abilities.buy && (
              <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                <PencilIcon /> Change
              </Button>
            )}
          </div>
        </div>
        <div className="relative mt-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-white/85">{b.owes >= 0 ? "We owe them" : "They owe us"}</p>
            <p className="text-[38px] leading-none font-semibold tabular-nums">{formatETB(Math.abs(b.owes))}</p>
            <p className="mt-1 text-sm text-white/85">
              {t("Bills {amount} · paid {amount2}", { amount: formatETB(b.billed), amount2: formatETB(b.paid) })}
                {b.returned ? ` · ${t("sent back {amount}", { amount: formatETB(b.returned) })}` : ""}
            </p>
          </div>
          {me?.abilities.pay && b.owes > 0 && (
            <Button className="h-12 bg-white px-7 text-base text-foreground shadow-pop hover:bg-white/90" onClick={() => setPaying(true)}>
              Pay {s.name.split(" ")[0]}
            </Button>
          )}
        </div>
      </section>

      {late.length > 0 && (
        <div className={cn("rounded-card p-4 text-sm", tones.peach.tile)}>
          <b className={tones.peach.ink}>Late:</b> {late.map((x) => `${x.code} (${formatETB(x.open)}, ${x.late_days} days late)`).join(", ")}
        </div>
      )}

      <Segmented<Show>
        aria-label="Show"
        value={show}
        onChange={setShow}
        options={[
          { value: "statement", label: "All money" },
          { value: "bills", label: `Bills (${d.bills.length})` },
          { value: "orders", label: `Buy orders (${d.orders.length})` },
        ]}
      />

      {show === "statement" &&
        (d.statement.length === 0 ? (
          <EmptyCard title="No money written down yet." text="Bills, payments and returns show here." tone={tones.sky} />
        ) : (
          <ul className="space-y-2">
            {d.statement.map((l) => {
              const t = l.kind === "bill" ? tones.rose : l.kind === "payment" ? tones.mint : tones.peach;
              const Icon = l.kind === "bill" ? ArrowUpIcon : l.kind === "payment" ? ArrowDownIcon : Undo2Icon;
              return (
                <li key={`${l.kind}-${l.id}`} className="flex items-center gap-3 rounded-card bg-card p-4 shadow-soft">
                  <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", t.tile, t.ink)}>
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {l.kind === "bill" ? "Bill" : l.kind === "payment" ? "Paid" : "Sent back"} <span className="font-normal text-muted-foreground">· {l.code}</span>
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {dayText(l.day)}
                      {l.text ? ` · ${l.text}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={cn("font-semibold tabular-nums", l.kind === "bill" ? "text-destructive" : t.ink)}>
                      {l.kind === "bill" ? "+" : "−"}
                      {formatETB(l.amount)}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">owe {formatETB(l.owes_after)}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        ))}

      {show === "bills" &&
        (d.bills.length === 0 ? (
          <EmptyCard title="No bills yet." tone={tones.sun} />
        ) : (
          <ul className="space-y-2">
            {d.bills.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 rounded-card bg-card p-4 shadow-soft">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {x.code}
                    {x.supplier_invoice_no ? <span className="font-normal text-muted-foreground"> · their no. {x.supplier_invoice_no}</span> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {dayText(x.invoice_date)}
                    {x.due_date ? ` · pay by ${dayText(x.due_date)}` : ""}
                  </p>
                </div>
                {x.open > 0 ? (
                  <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", x.late_days > 0 ? cn(tones.peach.bold, "text-white") : cn(tones.sun.tile, tones.sun.ink))}>
                    {x.late_days > 0 ? `${x.late_days} days late` : "To pay"} · {formatETB(x.open)}
                  </span>
                ) : (
                  <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", tones.mint.tile, tones.mint.ink)}>Paid</span>
                )}
                <p className="w-28 text-right font-semibold tabular-nums">{formatETB(x.total)}</p>
              </li>
            ))}
          </ul>
        ))}

      {show === "orders" &&
        (d.orders.length === 0 ? (
          <EmptyCard title="No buy orders yet." tone={tones.berry} />
        ) : (
          <ul className="space-y-2">
            {d.orders.map((o) => (
              <li key={o.id}>
                <Link href={`/dashboard/buying/orders/${o.id}`} className="flex flex-wrap items-center gap-3 rounded-card bg-card p-4 shadow-soft hover:shadow-pop">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{o.code}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {dayText(o.created_at)} · {(o.item_names ?? []).join(", ")}
                    </p>
                  </div>
                  <StatusPill look={ORDER_STATUS[o.status]} />
                  <p className="w-28 text-right font-semibold tabular-nums">{formatETB(o.total)}</p>
                </Link>
              </li>
            ))}
          </ul>
        ))}

      {me?.abilities.buy && (
        <Button variant="ghost" className={s.is_active ? "text-destructive" : ""} onClick={() => setToggling(true)}>
          {s.is_active ? "Turn off this supplier" : "Turn this supplier on again"}
        </Button>
      )}

      <SupplierDialog
        open={editing}
        supplier={s}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          load();
        }}
      />
      <PayDialog
        open={paying}
        suppliers={[{ ...s, owes: b.owes }]}
        startWith={paying ? { ...s, owes: b.owes } : null}
        onClose={() => setPaying(false)}
        onDone={() => {
          setPaying(false);
          load();
        }}
      />
      <ConfirmDialog
        open={toggling}
        title={s.is_active ? `Turn off ${s.name}?` : `Turn ${s.name} on?`}
        text={s.is_active ? "You can't make new buy orders for them. Their history stays." : "You can make buy orders for them again."}
        confirm={s.is_active ? "Turn off" : "Turn on"}
        danger={s.is_active}
        onClose={() => setToggling(false)}
        onConfirm={async () => {
          await Buying.editSupplier(s.id, { is_active: !s.is_active });
          setToggling(false);
          toast.success("Saved");
          load();
        }}
      />
    </div>
  );
}
