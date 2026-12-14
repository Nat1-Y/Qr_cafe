"use client";

import { t } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import { ArrowRightIcon, CheckCircle2Icon, ClipboardListIcon, ShoppingCartIcon, Undo2Icon, XCircleIcon, type IconType } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import { BackToBuying, DecideDialog, EmptyCard, LoadingCards, dayText, plural, qtyText } from "@/components/buying/buying-ui";
import type { OrderRow, RequestRow, ReturnRow } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Data = { requests: RequestRow[]; orders: OrderRow[]; returns: ReturnRow[] };
type Target = { kind: "request" | "order" | "return"; id: string; code: string; who: string; start: "approve" | "send_back" | "reject" };

export default function ApprovalsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [target, setTarget] = useState<Target | null>(null);

  const load = useCallback(() => {
    Buying.approvals()
      .then(setData)
      .catch((e) => toast.error(friendlyError(e, "Couldn't load. Please try again.")));
  }, []);
  useEffect(load, [load]);

  const total = data ? data.requests.length + data.orders.length + data.returns.length : 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <BackToBuying />
      <PageHeader title="Waiting for you" description={data ? (total ? `${plural(total, "thing")} to decide.` : "All done.") : " "} />

      {data === null ? (
        <LoadingCards />
      ) : total === 0 ? (
        <EmptyCard title="Nothing is waiting for you." text="When someone asks for items, or a big buy order or a return is sent, it shows here." />
      ) : (
        <>
          {data.requests.length > 0 && (
            <Group title="Requests" icon={ClipboardListIcon} tone={tones.sky}>
              {data.requests.map((r) => (
                <DecideCard
                  key={r.id}
                  href={`/dashboard/buying/requests/${r.id}`}
                  title={t("{value} asks for", { value: r.requested_by_name ?? "Staff" })}
                  code={r.code}
                  sub={[dayText(r.sent_at), r.needed_by ? `needed by ${dayText(r.needed_by)}` : null, r.rounds > 1 ? `sent ${r.rounds} times` : null].filter(Boolean).join(" · ")}
                  chips={r.items.map((i) => `${i.name} ${qtyText(i.quantity)} ${i.unit ?? ""}`)}
                  note={r.reason}
                  onPick={(start) => setTarget({ kind: "request", id: r.id, code: r.code, who: r.requested_by_name ?? "staff", start })}
                />
              ))}
            </Group>
          )}
          {data.orders.length > 0 && (
            <Group title="Buy orders" icon={ShoppingCartIcon} tone={tones.berry}>
              {data.orders.map((o) => (
                <DecideCard
                  key={o.id}
                  href={`/dashboard/buying/orders/${o.id}`}
                  title={o.supplier_name ?? "Supplier"}
                  code={o.code}
                  amount={o.total}
                  sub={[`by ${o.created_by_name ?? "buyer"}`, dayText(o.sent_at), o.rounds > 1 ? `sent ${o.rounds} times` : null].filter(Boolean).join(" · ")}
                  chips={o.item_names ?? []}
                  note={o.note}
                  onPick={(start) => setTarget({ kind: "order", id: o.id, code: o.code, who: o.created_by_name ?? "the buyer", start })}
                />
              ))}
            </Group>
          )}
          {data.returns.length > 0 && (
            <Group title="Returns" icon={Undo2Icon} tone={tones.peach}>
              {data.returns.map((r) => (
                <DecideCard
                  key={r.id}
                  href={`/dashboard/buying/returns?open=${r.id}`}
                  title={t("Send back to {value}", { value: r.supplier_name ?? "supplier" })}
                  code={r.code}
                  amount={r.total}
                  sub={[`by ${r.created_by_name ?? "staff"}`, r.order_code, dayText(r.created_at)].filter(Boolean).join(" · ")}
                  chips={[]}
                  note={r.reason}
                  onPick={(start) => setTarget({ kind: "return", id: r.id, code: r.code, who: r.created_by_name ?? "staff", start })}
                />
              ))}
            </Group>
          )}
        </>
      )}

      <DecideDialog
        open={target !== null}
        startWith={target?.start ?? null}
        title={t("Decide on {value}", { value: target?.code ?? "" })}
        description={target ? `From ${target.who}` : undefined}
        onClose={() => setTarget(null)}
        onDecide={async (decision, note) => {
          if (!target) return;
          const body = { decision, note: note || undefined };
          if (target.kind === "request") await Buying.decideRequest(target.id, body);
          else if (target.kind === "order") await Buying.decideOrder(target.id, body);
          else await Buying.decideReturn(target.id, body);
          toast.success(decision === "approve" ? "Approved" : decision === "send_back" ? "Sent back with your note" : "Rejected");
          setTarget(null);
          load();
        }}
      />
    </div>
  );
}

function Group({ title, icon: Icon, tone, children }: { title: string; icon: IconType; tone: Tone; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <span className={cn("grid size-8 place-items-center rounded-xl", tone.tile, tone.ink)}>
          <Icon className="size-4" />
        </span>
        {title}
      </h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function DecideCard({
  href,
  title,
  code,
  sub,
  chips,
  amount,
  note,
  onPick,
}: {
  href: string;
  title: string;
  code: string;
  sub: string;
  chips: string[];
  amount?: number;
  note?: string | null;
  onPick: (d: "approve" | "send_back" | "reject") => void;
}) {
  return (
    <article className="space-y-4 rounded-card bg-card p-5 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold">{title}</p>
          <p className="text-xs text-muted-foreground">
            {code} · {sub}
          </p>
        </div>
        {amount != null && <p className="text-xl font-semibold tabular-nums">{formatETB(amount)}</p>}
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chips.slice(0, 8).map((c, i) => (
            <span key={i} className="rounded-full bg-muted/70 px-3 py-1 text-sm">
              {c}
            </span>
          ))}
        </div>
      )}
      {note && <p className="rounded-2xl bg-muted/50 px-3.5 py-2.5 text-sm whitespace-pre-line">{note}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button className={cn("text-white", tones.mint.bold)} onClick={() => onPick("approve")}>
          <CheckCircle2Icon /> Approve
        </Button>
        <Button variant="secondary" className={tones.sun.ink} onClick={() => onPick("send_back")}>
          <Undo2Icon /> Send back
        </Button>
        <Button variant="secondary" className={tones.rose.ink} onClick={() => onPick("reject")}>
          <XCircleIcon /> Reject
        </Button>
        <Link href={href} className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
          Open <ArrowRightIcon className="size-4" />
        </Link>
      </div>
    </article>
  );
}
