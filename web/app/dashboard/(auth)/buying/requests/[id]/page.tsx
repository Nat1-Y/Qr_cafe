"use client";

import { t } from "@/lib/i18n";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import { CalendarIcon, CheckCircle2Icon, PencilIcon, SendIcon, ShoppingCartIcon, Undo2Icon, XCircleIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { tones } from "@/components/layout/sidebar/nav-data";
import { REQUEST_STATUS, toneOf } from "@/components/buying/buying-theme";
import { BackToBuying, DecideDialog, DecisionNote, EmptyCard, Letter, StatusPill, Timeline, dayText, qtyText, useBuyingMe } from "@/components/buying/buying-ui";
import { ConfirmDialog } from "@/components/buying/buying-dialogs";
import type { BuyEvent, RequestRow } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { getUser } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Detail = { request: RequestRow; order: { id: string; code: string; status: string } | null; events: BuyEvent[] };

export default function RequestPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { me } = useBuyingMe();
  const [d, setD] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);
  const [deciding, setDeciding] = useState<null | "approve" | "send_back" | "reject">(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    Buying.request(id)
      .then(setD)
      .catch((e) => {
        setMissing(true);
        toast.error(friendlyError(e, "Couldn't open this request."));
      });
  }, [id]);

  if (missing) return <EmptyCard title="We couldn't find this request." tone={tones.rose} action={<BackToBuying />} />;
  if (!d) return <Skeleton className="mx-auto h-96 max-w-3xl rounded-card" />;

  const r = d.request;
  const mineReq = r.requested_by === getUser()?.id;
  const a = me?.abilities;
  const canFix = (mineReq || a?.approve) && (r.status === "draft" || r.status === "sent_back");
  const canCancel = ((mineReq || a?.approve) && ["draft", "waiting", "sent_back"].includes(r.status)) || (r.status === "approved" && (a?.approve || a?.buy));

  async function send() {
    try {
      setD(await Buying.sendRequest(r.id));
      toast.success("Sent");
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 pt-2">
      <BackToBuying href="/dashboard/buying/requests" label="Requests" />

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-muted-foreground">{r.code}</p>
          <h1 className="text-[26px] leading-tight font-medium tracking-[-0.02em]">{t("Request from {value}", { value: r.requested_by_name ?? "staff" })}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            {r.sent_at && <span>{t("Sent {dayText}", { dayText: dayText(r.sent_at) })}</span>}
            {r.needed_by && (
              <span className="inline-flex items-center gap-1">
                <CalendarIcon className="size-4" /> Needed by {dayText(r.needed_by)}
              </span>
            )}
            {r.rounds > 1 && <span>{t("Sent {rounds} times", { rounds: r.rounds })}</span>}
          </p>
        </div>
        <StatusPill look={REQUEST_STATUS[r.status]} className="h-8 text-sm" />
      </header>

      <DecisionNote status={r.status} note={r.decision_note} by={r.decided_by_name} />

      {/* What to do now */}
      {a?.approve && r.status === "waiting" && (
        <div className="grid gap-2.5 sm:grid-cols-3">
          <Button className={cn("h-14 text-base text-white", tones.mint.bold)} onClick={() => setDeciding("approve")}>
            <CheckCircle2Icon className="size-5" /> Approve
          </Button>
          <Button className={cn("h-14 text-base text-white", tones.sun.bold)} onClick={() => setDeciding("send_back")}>
            <Undo2Icon className="size-5" /> Send back
          </Button>
          <Button className={cn("h-14 text-base text-white", tones.rose.bold)} onClick={() => setDeciding("reject")}>
            <XCircleIcon className="size-5" /> Reject
          </Button>
        </div>
      )}
      {canFix && (
        <div className="flex flex-wrap gap-2.5">
          <Button asChild className="h-12 px-6 text-base">
            <Link href={`/dashboard/buying/requests/new?edit=${r.id}`}>
              <PencilIcon /> {r.status === "sent_back" ? "Fix and send again" : "Change"}
            </Link>
          </Button>
          {r.status === "draft" && (
            <Button variant="outline" className="h-12" onClick={send}>
              <SendIcon /> Send for approval
            </Button>
          )}
        </div>
      )}
      {r.status === "approved" && a?.buy && (
        <Button asChild className={cn("h-12 px-6 text-base text-white", tones.berry.bold)}>
          <Link href={`/dashboard/buying/orders/new?requests=${r.id}`}>
            <ShoppingCartIcon /> Make a buy order
          </Link>
        </Button>
      )}
      {d.order && (
        <Link href={a?.seeAll ? `/dashboard/buying/orders/${d.order.id}` : "#"} className={cn("flex items-center gap-3 rounded-card p-4", tones.berry.tile)}>
          <ShoppingCartIcon className={cn("size-5", tones.berry.ink)} />
          <span className="text-sm">
            Ordered on buy order <b>{d.order.code}</b>
          </span>
        </Link>
      )}

      {/* Items */}
      <section className="space-y-2.5">
        <h2 className="font-semibold">Items</h2>
        <ul className="space-y-2">
          {r.items.map((i) => (
            <li key={i.id} className="flex items-center gap-3 rounded-card bg-card p-4 shadow-soft">
              <Letter text={i.name} tone={toneOf(i.inventory_item_id ?? i.name)} className="size-10 text-base" />
              <p className="min-w-0 flex-1 truncate font-semibold">{i.name}</p>
              <p className="text-lg font-semibold tabular-nums">
                {qtyText(i.quantity)} <span className="text-sm font-medium text-muted-foreground">{i.unit}</span>
              </p>
            </li>
          ))}
        </ul>
        {r.reason && <p className="rounded-card bg-muted/60 p-4 text-sm whitespace-pre-line">{t("Why: {reason}", { reason: r.reason })}</p>}
      </section>

      <section className="space-y-3 rounded-card bg-card p-5 shadow-soft">
        <h2 className="font-semibold">Every step</h2>
        <Timeline events={d.events} />
      </section>

      {canCancel && (
        <Button variant="ghost" className="text-destructive" onClick={() => setCancelling(true)}>
          Cancel this request
        </Button>
      )}

      <DecideDialog
        open={deciding !== null}
        startWith={deciding}
        title={t("Decide on {code}", { code: r.code })}
        description={t("From {value}", { value: r.requested_by_name ?? "staff" })}
        onClose={() => setDeciding(null)}
        onDecide={async (decision, note) => {
          setD(await Buying.decideRequest(r.id, { decision, note: note || undefined }));
          setDeciding(null);
          toast.success(decision === "approve" ? "Approved" : decision === "send_back" ? "Sent back with your note" : "Rejected");
        }}
      />
      <ConfirmDialog
        open={cancelling}
        title={t("Cancel {code}?", { code: r.code })}
        text="It stays in the history."
        confirm="Cancel request"
        danger
        noteLabel="Why?"
        onClose={() => setCancelling(false)}
        onConfirm={async (note) => {
          await Buying.cancelRequest(r.id, note || undefined);
          toast.success("Cancelled");
          router.push("/dashboard/buying");
        }}
      />
    </div>
  );
}
