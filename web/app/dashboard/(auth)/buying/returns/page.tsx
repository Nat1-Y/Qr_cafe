"use client";
import { t } from "@/lib/i18n";
/* eslint-disable react-hooks/set-state-in-effect -- forms reset when a dialog opens; lists reload when a filter changes */

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import { CheckCircle2Icon, PencilIcon, Undo2Icon, XCircleIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { tones } from "@/components/layout/sidebar/nav-data";
import { RETURN_STATUS, toneOf } from "@/components/buying/buying-theme";
import { BackToBuying, DecideDialog, DecisionNote, EmptyCard, Letter, LoadingCards, StatusPill, Timeline, dayText, qtyText, useBuyingMe } from "@/components/buying/buying-ui";
import { ConfirmDialog, ReturnDialog } from "@/components/buying/buying-dialogs";
import type { BuyEvent, OrderDetail, ReturnRow } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { getUser } from "@/lib/auth";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Show = "waiting" | "all";
type Detail = {
  return: ReturnRow;
  items: { id: string; order_item_id: string; name: string; unit: string | null; quantity: number; unit_price: number; line_total: number }[];
  events: BuyEvent[];
};

export default function ReturnsPage() {
  return (
    <Suspense fallback={<LoadingCards />}>
      <Returns />
    </Suspense>
  );
}

function Returns() {
  const params = useSearchParams();
  const [show, setShow] = useState<Show>("waiting");
  const [rows, setRows] = useState<ReturnRow[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(params.get("open"));

  const load = useCallback(() => {
    setRows(null);
    Buying.returns({ status: show === "waiting" ? "waiting,sent_back" : undefined })
      .then(setRows)
      .catch((e) => toast.error(friendlyError(e, "Couldn't load returns.")));
  }, [show]);
  useEffect(load, [load]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <BackToBuying />
      <PageHeader title="Returns" description="Bad or wrong goods sent back to suppliers. Start a return from the buy order." />
      <Segmented<Show>
        aria-label="Which returns"
        value={show}
        onChange={setShow}
        options={[
          { value: "waiting", label: "Waiting" },
          { value: "all", label: "All" },
        ]}
      />
      {rows === null ? (
        <LoadingCards />
      ) : rows.length === 0 ? (
        <EmptyCard icon={Undo2Icon} tone={tones.peach} title={show === "waiting" ? "No returns waiting." : "No returns yet."} />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setOpenId(r.id)}
                className="flex w-full flex-col gap-3 rounded-card bg-card p-5 text-left shadow-soft outline-none transition-[transform,box-shadow] hover:shadow-pop focus-visible:ring-4 focus-visible:ring-ring motion-safe:hover:-translate-y-px sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <Letter text={r.supplier_name ?? "?"} tone={toneOf(r.supplier_id)} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {r.supplier_name} <span className="font-normal text-muted-foreground">· {r.code}</span>
                    </p>
                    <p className="truncate text-sm text-muted-foreground">{r.reason}</p>
                    <p className="text-xs text-muted-foreground">{t("{dayText} · by {value} · {order_code}", { dayText: dayText(r.created_at), value: r.created_by_name ?? "staff", order_code: r.order_code })}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end">
                  <StatusPill look={RETURN_STATUS[r.status]} />
                  <p className="text-xl font-semibold tabular-nums">{formatETB(r.total)}</p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ReturnSheet id={openId} onClose={() => setOpenId(null)} onChanged={load} />
    </div>
  );
}

function ReturnSheet({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const { me } = useBuyingMe();
  const [d, setD] = useState<Detail | null>(null);
  const [deciding, setDeciding] = useState<null | "approve" | "send_back" | "reject">(null);
  const [fixing, setFixing] = useState<OrderDetail | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!id) return;
    setD(null);
    Buying.returnOne(id)
      .then(setD)
      .catch((e) => {
        toast.error(friendlyError(e, "Couldn't open this return."));
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const r = d?.return;
  const mine = r?.created_by === getUser()?.id;
  const canFix = r && r.status === "sent_back" && (mine || me?.abilities.approve);
  const busyElsewhere = deciding !== null || fixing !== null || cancelling;

  async function startFix() {
    if (!r) return;
    try {
      setFixing(await Buying.order(r.order_id));
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  return (
    <>
      <Dialog open={id !== null && !busyElsewhere} onOpenChange={(o) => !o && onClose()}>
        <DialogContent side="right" className="gap-5">
          {!d || !r ? (
            <div className="space-y-4 pt-8">
              <DialogTitle className="sr-only">Loading</DialogTitle>
              <Skeleton className="h-16 rounded-card" />
              <Skeleton className="h-40 rounded-card" />
            </div>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>
                  {r.code} · {r.supplier_name}
                </DialogTitle>
                <DialogDescription>
                  From{" "}
                  <Link href={`/dashboard/buying/orders/${r.order_id}`} className="font-semibold text-primary hover:underline">
                    {r.order_code}
                  </Link>{" "}
                  · by {r.created_by_name ?? "staff"}
                </DialogDescription>
              </DialogHeader>
              <div className="flex items-center justify-between">
                <StatusPill look={RETURN_STATUS[r.status]} />
                <p className="text-2xl font-semibold tabular-nums">{formatETB(r.total)}</p>
              </div>
              <DecisionNote status={r.status} note={r.decision_note} by={r.decided_by_name} />
              {r.reason && <p className={cn("rounded-2xl p-4 text-sm whitespace-pre-line", tones.peach.tile)}>{t("Why: {reason}", { reason: r.reason })}</p>}
              <ul className="space-y-2">
                {d.items.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3 rounded-2xl bg-muted/50 p-3.5 text-sm">
                    <span className="truncate font-semibold">{i.name}</span>
                    <span className="tabular-nums">
                      {qtyText(i.quantity)} {i.unit} · {formatETB(i.line_total)}
                    </span>
                  </li>
                ))}
              </ul>
              {me?.abilities.approve && r.status === "waiting" && (
                <div className="grid grid-cols-3 gap-2">
                  <Button className={cn("text-white", tones.mint.bold)} onClick={() => setDeciding("approve")}>
                    <CheckCircle2Icon /> Approve
                  </Button>
                  <Button className={cn("text-white", tones.sun.bold)} onClick={() => setDeciding("send_back")}>
                    <Undo2Icon /> Send back
                  </Button>
                  <Button className={cn("text-white", tones.rose.bold)} onClick={() => setDeciding("reject")}>
                    <XCircleIcon /> Reject
                  </Button>
                </div>
              )}
              {canFix && (
                <Button onClick={startFix}>
                  <PencilIcon /> Fix and send again
                </Button>
              )}
              <div className="space-y-3">
                <p className="text-sm font-semibold">Every step</p>
                <Timeline events={d.events} />
              </div>
              {(mine || me?.abilities.approve) && ["waiting", "sent_back"].includes(r.status) && (
                <Button variant="ghost" className="mt-auto self-start text-destructive" onClick={() => setCancelling(true)}>
                  Cancel this return
                </Button>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {r && (
        <>
          <DecideDialog
            open={deciding !== null}
            startWith={deciding}
            title={t("Decide on {code}", { code: r.code })}
            description={t("{supplier_name} · {amount}", { supplier_name: r.supplier_name, amount: formatETB(r.total) })}
            onClose={() => setDeciding(null)}
            onDecide={async (decision, note) => {
              setD(await Buying.decideReturn(r.id, { decision, note: note || undefined }));
              setDeciding(null);
              toast.success(decision === "approve" ? "Approved. The store and what you owe are updated." : decision === "send_back" ? "Sent back with your note" : "Rejected");
              onChanged();
            }}
          />
          {fixing && d && (
            <ReturnDialog
              open
              orderId={r.order_id}
              items={fixing.items}
              editReturn={{ id: r.id, reason: r.reason, lines: d.items.map((i) => ({ order_item_id: i.order_item_id, quantity: i.quantity })) }}
              onClose={() => setFixing(null)}
              onDone={async () => {
                setFixing(null);
                setD(await Buying.returnOne(r.id));
                onChanged();
              }}
            />
          )}
          <ConfirmDialog
            open={cancelling}
            title={t("Cancel {code}?", { code: r.code })}
            confirm="Cancel return"
            danger
            noteLabel="Why?"
            onClose={() => setCancelling(false)}
            onConfirm={async (note) => {
              setD(await Buying.cancelReturn(r.id, note || undefined));
              setCancelling(false);
              toast.success("Cancelled");
              onChanged();
            }}
          />
        </>
      )}
    </>
  );
}
