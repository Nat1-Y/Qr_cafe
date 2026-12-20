"use client";

import { t } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import {
  BanknoteIcon,
  CheckCircle2Icon,
  CheckIcon,
  PackageCheckIcon,
  PencilIcon,
  PhoneIcon,
  PrinterIcon,
  ReceiptTextIcon,
  SendIcon,
  Undo2Icon,
  XCircleIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import { ORDER_STATUS, RETURN_STATUS, toneOf } from "@/components/buying/buying-theme";
import { BackToBuying, DecideDialog, DecisionNote, EmptyCard, Letter, StatusPill, Timeline, dayText, qtyText, timeText, useBuyingMe } from "@/components/buying/buying-ui";
import { BillDialog, ConfirmDialog, PayDialog, ReceiveDialog, ReturnDialog } from "@/components/buying/buying-dialogs";
import type { OrderDetail, Supplier } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// The five steps a buy order goes through, for the progress bar.
const STEPS = [
  { key: "made", label: "Made" },
  { key: "approved", label: "Approved" },
  { key: "ordered", label: "Ordered" },
  { key: "in", label: "Goods in" },
  { key: "billed", label: "Bill" },
] as const;

function stepIndex(d: OrderDetail) {
  const s = d.order.status;
  if (d.invoices.some((i) => !i.is_void)) return 4;
  if (["partly_received", "received", "closed"].includes(s)) return 3;
  if (s === "ordered") return 2;
  if (s === "approved") return 1;
  return 0;
}

type Confirm = null | "ordered" | "cancel" | "close";

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useBuyingMe();
  const [d, setD] = useState<OrderDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [deciding, setDeciding] = useState<null | "approve" | "send_back" | "reject">(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [receiving, setReceiving] = useState(false);
  const [billing, setBilling] = useState(false);
  const [returning, setReturning] = useState(false);
  const [paying, setPaying] = useState<Supplier | null>(null);

  const load = useCallback(() => {
    Buying.order(id)
      .then(setD)
      .catch((e) => {
        setMissing(true);
        toast.error(friendlyError(e, "Couldn't open this buy order."));
      });
  }, [id]);
  useEffect(load, [load]);

  if (missing) return <EmptyCard title="We couldn't find this buy order." tone={tones.rose} action={<BackToBuying />} />;
  if (!d) return <Skeleton className="mx-auto h-[32rem] max-w-4xl rounded-card" />;

  const o = d.order;
  const a = me?.abilities;
  const s = o.status;
  const editable = s === "draft" || s === "sent_back";
  const receivable = ["approved", "ordered", "partly_received"].includes(s);
  const anyIn = d.items.some((l) => l.received_qty > 0);
  const step = stepIndex(d);
  const ended = s === "cancelled" || s === "rejected";

  async function openPay() {
    try {
      const sup: { supplier: Supplier; balance: { owes: number } } = await Buying.supplier(o.supplier_id);
      setPaying({ ...sup.supplier, owes: sup.balance.owes });
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <div className="flex items-center justify-between print:hidden">
        <BackToBuying href="/dashboard/buying/orders" label="Buy orders" />
        <Button variant="ghost" size="sm" onClick={() => window.print()}>
          <PrinterIcon /> Print
        </Button>
      </div>

      {/* Head */}
      <header className="flex flex-wrap items-start gap-4">
        <Letter text={o.supplier_name ?? "?"} tone={toneOf(o.supplier_id)} className="size-14 text-2xl" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-muted-foreground">{t("Buy order {code}", { code: o.code })}</p>
          <h1 className="text-[26px] leading-tight font-medium tracking-[-0.02em]">{o.supplier_name}</h1>
          <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-muted-foreground">
            <span>{o.created_by_name ? t("Made {day} by {name}", { day: dayText(o.created_at), name: o.created_by_name }) : t("Made {day}", { day: dayText(o.created_at) })}</span>
            {o.expected_date && <span>{t("Comes {dayText}", { dayText: dayText(o.expected_date) })}</span>}
            {o.location_name && <span>{t("Goes to {location_name}", { location_name: o.location_name })}</span>}
            {d.supplier?.phone && (
              <a href={`tel:${d.supplier.phone}`} className="inline-flex items-center gap-1 font-semibold text-primary print:hidden">
                <PhoneIcon className="size-4" /> {d.supplier.phone}
              </a>
            )}
          </p>
        </div>
        <div className="text-right">
          <StatusPill look={ORDER_STATUS[s]} className="h-8 text-sm" />
          <p className="mt-2 text-[28px] leading-none font-semibold tabular-nums">{formatETB(o.total)}</p>
        </div>
      </header>

      {/* Where it is now */}
      {!ended && (
        <ol className="grid grid-cols-5 gap-1.5" aria-label="Steps">
          {STEPS.map((st, i) => {
            const done = i <= step;
            return (
              <li key={st.key} className="space-y-1.5 text-center">
                <span className={cn("block h-2 rounded-full", done ? tones.berry.bold : "bg-muted")} />
                <span className={cn("text-xs font-semibold", done ? tones.berry.ink : "text-muted-foreground")}>{st.label}</span>
              </li>
            );
          })}
        </ol>
      )}

      <DecisionNote status={s} note={o.decision_note} by={o.decided_by_name} />

      {/* The next thing to do, big */}
      <div className="flex flex-wrap gap-2.5 print:hidden">
        {a?.approve && s === "waiting" && (
          <>
            <Big tone={tones.mint} onClick={() => setDeciding("approve")} icon={<CheckCircle2Icon className="size-5" />}>
              Approve
            </Big>
            <Big tone={tones.sun} onClick={() => setDeciding("send_back")} icon={<Undo2Icon className="size-5" />}>
              Send back
            </Big>
            <Big tone={tones.rose} onClick={() => setDeciding("reject")} icon={<XCircleIcon className="size-5" />}>
              Reject
            </Big>
          </>
        )}
        {a?.buy && editable && (
          <>
            <Button asChild className="h-12 px-6 text-base">
              <Link href={`/dashboard/buying/orders/new?edit=${o.id}`}>
                <PencilIcon /> {s === "sent_back" ? "Fix and send again" : "Change"}
              </Link>
            </Button>
            {s === "draft" && (
              <Button
                variant="outline"
                className="h-12"
                onClick={async () => {
                  try {
                    setD(await Buying.submitOrder(o.id));
                    toast.success("Sent");
                  } catch (e) {
                    toast.error(friendlyError(e));
                  }
                }}>
                <SendIcon /> Send for approval
              </Button>
            )}
          </>
        )}
        {a?.buy && s === "approved" && (
          <Big tone={tones.berry} onClick={() => setConfirm("ordered")} icon={<SendIcon className="size-5" />}>
            I gave it to the supplier
          </Big>
        )}
        {a?.receive && receivable && (
          <Big tone={tones.mint} onClick={() => setReceiving(true)} icon={<PackageCheckIcon className="size-5" />}>
            Goods came in
          </Big>
        )}
        {a?.buy && d.money.not_billed > 0.009 && (
          <Big tone={tones.sun} onClick={() => setBilling(true)} icon={<ReceiptTextIcon className="size-5" />}>
            Write their bill
          </Big>
        )}
        {a?.pay && d.money.billed > 0 && (
          <Button variant="outline" className="h-12" onClick={openPay}>
            <BanknoteIcon /> Pay supplier
          </Button>
        )}
        {a?.receive && anyIn && d.items.some((l) => l.can_return > 0) && (
          <Button variant="outline" className="h-12" onClick={() => setReturning(true)}>
            <Undo2Icon /> Send goods back
          </Button>
        )}
      </div>

      {/* Items */}
      <section className="overflow-hidden rounded-card bg-card shadow-soft">
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h2 className="font-semibold">Items</h2>
          <p className="text-xs text-muted-foreground">
            {o.vat_percent ? (o.prices_include_vat ? "Prices have VAT inside" : `${o.vat_percent}% VAT added`) : "No VAT"}
          </p>
        </div>
        <ul className="divide-y divide-primary/[0.05]">
          {d.items.map((l) => {
            const pct = l.quantity ? Math.min(100, ((l.received_qty + l.rejected_qty) / l.quantity) * 100) : 0;
            const tone = toneOf(l.inventory_item_id ?? l.name);
            return (
              <li key={l.id} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Letter text={l.name} tone={tone} className="size-10 text-base" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{l.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {qtyText(l.quantity)} {l.unit} × {formatETB(l.unit_price)}
                    </p>
                  </div>
                  <p className="font-semibold tabular-nums">{formatETB(l.line_total)}</p>
                </div>
                {(anyIn || receivable) && (
                  <div className="space-y-1 pl-[52px]">
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className={cn("h-full rounded-full", l.still_to_come > 0 ? tones.ocean.bold : tones.mint.bold)} style={{ width: `${pct}%` }} />
                    </div>
                    <p className="flex flex-wrap gap-x-3 text-xs">
                      <span className={tones.mint.ink}>{t("Came {qtyText}", { qtyText: qtyText(l.received_qty) })}</span>
                      {l.rejected_qty > 0 && <span className={tones.rose.ink}>{t("Not taken {qtyText}", { qtyText: qtyText(l.rejected_qty) })}</span>}
                      {l.returned_qty > 0 && <span className={tones.peach.ink}>{t("Sent back {qtyText}", { qtyText: qtyText(l.returned_qty) })}</span>}
                      {l.still_to_come > 0 && <span className="text-muted-foreground">{t("Still to come {qtyText}", { qtyText: qtyText(l.still_to_come) })}</span>}
                    </p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="space-y-1 bg-muted/40 px-5 py-4 text-sm">
          <Row label="Before VAT" value={formatETB(o.subtotal)} />
          <Row label="VAT" value={formatETB(o.vat)} />
          <Row label="Total" value={formatETB(o.total)} strong />
        </div>
      </section>

      {/* Money */}
      {anyIn && (
        <section className="grid gap-3 sm:grid-cols-3">
          <Tile label="Goods that came in" value={formatETB(d.money.received_value)} tone={tones.mint} />
          <Tile label="Bills written" value={formatETB(d.money.billed)} tone={tones.sun} />
          <Tile label="No bill yet" value={formatETB(d.money.not_billed)} tone={d.money.not_billed > 0.009 ? tones.rose : tones.sea} />
        </section>
      )}

      {/* Goods in, bills, returns */}
      {d.receipts.length > 0 && (
        <Block title="Goods in">
          {d.receipts.map((r) => (
            <div key={r.id} className="rounded-2xl bg-muted/50 p-4">
              <p className="text-sm font-semibold">
                {r.code} · {timeText(r.received_at)}
                <span className="font-normal text-muted-foreground">
                  {r.received_by_name ? ` · ${r.received_by_name}` : ""}
                  {r.location_name ? ` · into ${r.location_name}` : ""}
                </span>
              </p>
              <ul className="mt-1.5 space-y-0.5 text-sm">
                {r.lines.map((x, i) => (
                  <li key={i}>
                    <CheckIcon className={cn("mr-1 inline size-3.5", tones.mint.ink)} />
                    {x.name}: took <b>{qtyText(x.accepted_qty)}</b> {x.unit}
                    {x.rejected_qty > 0 && (
                      <span className={tones.rose.ink}>{t(", didn't take {qtyText} ({reason})", { qtyText: qtyText(x.rejected_qty), reason: x.reason })}</span>
                    )}
                  </li>
                ))}
              </ul>
              {r.note && <p className="mt-1 text-sm text-muted-foreground">{r.note}</p>}
            </div>
          ))}
        </Block>
      )}
      {d.invoices.length > 0 && (
        <Block title="Bills">
          {d.invoices.map((i) => {
            const diff = i.expected_total == null ? 0 : Math.round((i.total - i.expected_total) * 100) / 100;
            return (
              <div key={i.id} className={cn("flex flex-wrap items-center gap-3 rounded-2xl p-4", i.is_void ? "bg-muted/40 opacity-60" : tones.sun.tile)}>
                <ReceiptTextIcon className={cn("size-5", tones.sun.ink)} />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-semibold">
                    {i.code}
                    {i.supplier_invoice_no ? ` · their no. ${i.supplier_invoice_no}` : ""}
                    {i.is_void ? " · cancelled" : ""}
                  </p>
                  <p className="text-muted-foreground">
                    {dayText(i.invoice_date)}
                    {i.due_date ? ` · pay by ${dayText(i.due_date)}` : ""}
                    {Math.abs(diff) >= 0.01 && !i.is_void && <span className="font-medium text-destructive"> · {diff > 0 ? t("{amount} more than the goods", { amount: formatETB(diff) }) : t("{amount} less than the goods", { amount: formatETB(-diff) })}</span>}
                  </p>
                </div>
                <p className="font-semibold tabular-nums">{formatETB(i.total)}</p>
              </div>
            );
          })}
        </Block>
      )}
      {d.returns.length > 0 && (
        <Block title="Returns">
          {d.returns.map((r) => (
            <Link key={r.id} href={`/dashboard/buying/returns?open=${r.id}`} className="flex flex-wrap items-center gap-3 rounded-2xl bg-muted/50 p-4 hover:bg-muted/70">
              <Undo2Icon className={cn("size-5", tones.peach.ink)} />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">{r.code}</p>
                <p className="truncate text-muted-foreground">{r.reason}</p>
              </div>
              <StatusPill look={RETURN_STATUS[r.status]} />
              <p className="font-semibold tabular-nums">{formatETB(r.total)}</p>
            </Link>
          ))}
        </Block>
      )}
      {d.requests.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Made from{" "}
          {d.requests.map((r, i) => (
            <span key={r.id}>
              {i > 0 && ", "}
              <Link href={`/dashboard/buying/requests/${r.id}`} className="font-semibold text-primary hover:underline">
                {r.code}
              </Link>{" "}
              ({r.requested_by_name})
            </span>
          ))}
          .
        </p>
      )}
      {o.note && <p className="rounded-card bg-muted/60 p-4 text-sm whitespace-pre-line">{t("Note: {note}", { note: o.note })}</p>}

      <section className="space-y-3 rounded-card bg-card p-5 shadow-soft print:hidden">
        <h2 className="font-semibold">Every step</h2>
        <Timeline events={d.events} />
      </section>

      <div className="flex flex-wrap gap-2 print:hidden">
        {a?.buy && ["draft", "waiting", "sent_back", "approved", "ordered"].includes(s) && (
          <Button variant="ghost" className="text-destructive" onClick={() => setConfirm("cancel")}>
            Cancel this buy order
          </Button>
        )}
        {(a?.buy || a?.receive) && s === "partly_received" && (
          <Button variant="ghost" onClick={() => setConfirm("close")}>
            The rest will not come: close it
          </Button>
        )}
      </div>

      {/* Windows */}
      <DecideDialog
        open={deciding !== null}
        startWith={deciding}
        title={t("Decide on {code}", { code: o.code })}
        description={t("{supplier_name} · {amount}", { supplier_name: o.supplier_name, amount: formatETB(o.total) })}
        onClose={() => setDeciding(null)}
        onDecide={async (decision, note) => {
          setD(await Buying.decideOrder(o.id, { decision, note: note || undefined }));
          setDeciding(null);
          toast.success(decision === "approve" ? "Approved" : decision === "send_back" ? "Sent back with your note" : "Rejected");
        }}
      />
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "ordered" ? "Did you give the order to the supplier?" : confirm === "cancel" ? `Cancel ${o.code}?` : `Close ${o.code}?`}
        text={
          confirm === "ordered"
            ? "By phone, Telegram or on paper. Then the storekeeper waits for the goods."
            : confirm === "cancel"
              ? "Its requests can be ordered again."
              : "No more goods will come for this order."
        }
        confirm={confirm === "ordered" ? "Yes, ordered" : confirm === "cancel" ? "Cancel order" : "Close it"}
        danger={confirm === "cancel"}
        noteLabel={confirm === "ordered" ? "How? (example: called Abebe)" : "Why?"}
        onClose={() => setConfirm(null)}
        onConfirm={async (note) => {
          const n = note || undefined;
          const next = confirm === "ordered" ? await Buying.markOrdered(o.id, n) : confirm === "cancel" ? await Buying.cancelOrder(o.id, n) : await Buying.closeOrder(o.id, n);
          setD(next);
          setConfirm(null);
          toast.success("Saved");
        }}
      />
      <ReceiveDialog
        open={receiving}
        order={{ id: o.id, code: o.code, supplier_name: o.supplier_name, location_id: o.location_id, items: d.items }}
        onClose={() => setReceiving(false)}
        onDone={(next) => {
          setD(next);
          setReceiving(false);
        }}
      />
      <BillDialog
        open={billing}
        detail={d}
        onClose={() => setBilling(false)}
        onDone={(next) => {
          setD(next);
          setBilling(false);
        }}
      />
      <ReturnDialog
        open={returning}
        orderId={o.id}
        items={d.items}
        onClose={() => setReturning(false)}
        onDone={() => {
          setReturning(false);
          load();
        }}
      />
      <PayDialog
        open={paying !== null}
        suppliers={paying ? [paying] : []}
        startWith={paying}
        onClose={() => setPaying(null)}
        onDone={() => {
          setPaying(null);
          load();
        }}
      />
    </div>
  );
}

function Big({ tone, onClick, icon, children }: { tone: Tone; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <Button className={cn("h-12 px-6 text-base text-white", tone.bold)} onClick={onClick}>
      {icon}
      {children}
    </Button>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <p className={cn("flex justify-between tabular-nums", strong ? "text-base font-semibold" : "text-muted-foreground")}>
      <span>{label}</span>
      <span>{value}</span>
    </p>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone: Tone }) {
  return (
    <div className={cn("rounded-card p-4", tone.tile)}>
      <p className={cn("text-sm font-medium", tone.ink)}>{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5 rounded-card bg-card p-5 shadow-soft">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}
