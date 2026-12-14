"use client";

import { tn } from "@/lib/i18n";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import { CalendarIcon, Loader2, SendIcon, SparklesIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { tones } from "@/components/layout/sidebar/nav-data";
import {
  BackToBuying,
  ChoiceCards,
  DecisionNote,
  Field,
  ItemPicker,
  linesOut,
  newKey,
  plural,
  todayStr,
} from "@/components/buying/buying-ui";
import type { Line, PickItem, RequestRow } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// Ask for items: tap what you need, say how many, send.
// ?edit=<id> opens a request that was sent back, to fix it and send again.

const addDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

type When = "none" | "today" | "tomorrow" | "week" | "pick";

export default function AskPage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-96 max-w-4xl rounded-card" />}>
      <Ask />
    </Suspense>
  );
}

function Ask() {
  const router = useRouter();
  const params = useSearchParams();
  const editId = params.get("edit");
  const [items, setItems] = useState<PickItem[] | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [when, setWhen] = useState<When>("none");
  const [day, setDay] = useState("");
  const [reason, setReason] = useState("");
  const [editing, setEditing] = useState<RequestRow | null>(null);
  const [busy, setBusy] = useState<"send" | "save" | null>(null);

  useEffect(() => {
    Buying.items()
      .then(setItems)
      .catch((e) => toast.error(friendlyError(e, "Couldn't load the store items.")));
  }, []);

  useEffect(() => {
    if (!editId) return;
    Buying.request(editId)
      .then((d: { request: RequestRow }) => {
        const r = d.request;
        setEditing(r);
        setLines(r.items.map((i) => ({ ...i, key: newKey() })));
        setReason(r.reason ?? "");
        if (r.needed_by) {
          setWhen("pick");
          setDay(r.needed_by);
        }
      })
      .catch((e) => toast.error(friendlyError(e, "Couldn't open this request.")));
  }, [editId]);

  const lowCount = useMemo(() => (items ?? []).filter((i) => i.min_quantity > 0 && i.in_stock < i.min_quantity).length, [items]);
  const neededBy = when === "today" ? todayStr() : when === "tomorrow" ? addDays(1) : when === "week" ? addDays(7) : when === "pick" ? day : "";
  const ready = lines.some((l) => l.quantity > 0);
  const canEdit = !editing || editing.status === "draft" || editing.status === "sent_back";

  async function addLow() {
    try {
      const low: Array<Omit<Line, "key">> = await Buying.lowItems();
      const have = new Set(lines.map((l) => l.inventory_item_id));
      const add = low.filter((l) => !have.has(l.inventory_item_id)).map((l) => ({ ...l, key: newKey() }));
      setLines([...lines, ...add]);
      toast.success(add.length ? `${plural(add.length, "item")} added` : "Those are already on your list");
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  async function submit(send: boolean) {
    if (!ready) return;
    setBusy(send ? "send" : "save");
    try {
      const body = { items: linesOut(lines), needed_by: neededBy || null, reason: reason.trim() || null, send };
      const d = editing ? await Buying.editRequest(editing.id, body) : await Buying.createRequest(body);
      const r: RequestRow = d.request;
      toast.success(
        !send ? "Saved. Send it when you are ready." : r.status === "approved" ? "Sent and approved." : "Sent. You will see here when it is approved.",
      );
      router.push(`/dashboard/buying/requests/${r.id}`);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't send. Please try again."));
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <BackToBuying />
      <div className="space-y-1">
        <h1 className="text-[26px] leading-tight font-medium tracking-[-0.02em] sm:text-title">
          {editing ? `Fix ${editing.code}` : "Ask for items"}
        </h1>
        <p className="text-muted-foreground">{editing ? "Change what is needed, then send it again." : "Tap what you need. Then send it for approval."}</p>
      </div>

      {editing && <DecisionNote status={editing.status} note={editing.decision_note} by={editing.decided_by_name} />}
      {editing && !canEdit && (
        <p className="rounded-card bg-muted/60 p-4 text-sm">This request was already sent or decided, so it can&apos;t be changed.</p>
      )}

      {lowCount > 0 && lines.length === 0 && !editing && (
        <button
          type="button"
          onClick={addLow}
          className={cn("flex w-full items-center gap-4 rounded-card p-5 text-left transition-[filter] hover:brightness-[0.98]", tones.sun.tile)}>
          <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl text-white", tones.sun.bold)}>
            <SparklesIcon className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{tn(lowCount, "{n} item is running low", "{n} items are running low")}</span>
            <span className="block text-sm text-muted-foreground">Tap to add them all with a good amount. You can change it.</span>
          </span>
        </button>
      )}

      <ItemPicker items={items} lines={lines} onChange={setLines} />

      <section className="space-y-4 rounded-card bg-card p-5 shadow-soft">
        <Field label="When do you need it?">
          <ChoiceCards<When>
            ariaLabel="When you need it"
            columns="sm:grid-cols-5"
            value={when}
            onChange={setWhen}
            options={[
              { value: "none", label: "Any time", tone: tones.sea },
              { value: "today", label: "Today", tone: tones.rose },
              { value: "tomorrow", label: "Tomorrow", tone: tones.peach },
              { value: "week", label: "This week", tone: tones.sky },
              { value: "pick", label: "Pick a day", icon: CalendarIcon, tone: tones.lilac },
            ]}
          />
        </Field>
        {when === "pick" && (
          <Input type="date" aria-label="Day you need it" min={todayStr()} value={day} onChange={(e) => setDay(e.target.value)} className="w-52" />
        )}
        <Field label="Why do you need it?" hint="you can skip this" htmlFor="reason">
          <Textarea id="reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Example: for the weekend, we expect many guests" />
        </Field>
      </section>

      {/* Stays at the bottom of the screen */}
      <div className="glass sticky bottom-3 z-30 rounded-card px-4 py-3 shadow-pop">
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 truncate text-sm font-medium">{lines.length ? plural(lines.length, "item") : "Nothing chosen yet"}</p>
          {!editing && (
            <Button variant="ghost" onClick={() => submit(false)} disabled={!ready || !!busy || !canEdit}>
              {busy === "save" && <Loader2 className="animate-spin" />}
              Save, send later
            </Button>
          )}
          <Button className="h-12 px-6 text-base" onClick={() => submit(true)} disabled={!ready || !!busy || !canEdit}>
            {busy === "send" ? <Loader2 className="animate-spin" /> : <SendIcon />}
            {editing ? "Send again" : "Send for approval"}
          </Button>
        </div>
      </div>
    </div>
  );
}
