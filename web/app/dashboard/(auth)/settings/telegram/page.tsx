"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangleIcon, ChefHatIcon, ClockIcon, MessageSquareTextIcon, PlusIcon, SendIcon, UsersIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { ConnectDialog } from "@/components/telegram/ConnectDialog";
import { LinkCard } from "@/components/telegram/LinkCard";
import { friendlyError } from "@/lib/errors";
import {
  BOT_COMMANDS,
  Telegram,
  type ConnectLink,
  type LinkKind,
  type TelegramLink,
  type TelegramOverview,
  type TelegramSettings,
} from "@/lib/telegram";

// Settings › Telegram. The owner connects their own Telegram (sales reports,
// cancelled orders, low stock…), the café's staff group (new QR orders, call
// waiter) and kitchen groups (what to make), and sets the times and limits.

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-wrap items-center justify-between gap-3 py-3">
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-foreground">{label}</span>
        {hint ? <span className="block text-sm text-muted-foreground">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

function LimitsCard({ settings, onSaved }: { settings: TelegramSettings; onSaved: (s: TelegramSettings) => void }) {
  const [draft, setDraft] = useState(settings);
  const [saving, setSaving] = useState(false);
  const changed = (Object.keys(settings) as Array<keyof TelegramSettings>).some((k) => draft[k] !== settings[k]);

  const save = async () => {
    setSaving(true);
    try {
      const patch: Partial<TelegramSettings> = {};
      for (const k of Object.keys(settings) as Array<keyof TelegramSettings>) {
        if (draft[k] !== settings[k]) (patch as Record<string, unknown>)[k] = draft[k];
      }
      const saved = await Telegram.saveSettings(patch);
      onSaved(saved);
      setDraft(saved);
      toast.success("Saved");
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const time = (k: "reportTime" | "openFrom" | "openUntil" | "housekeepingTime") => (
    <Input type="time" value={draft[k] ?? ""} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} className="w-32" />
  );
  const number = (k: keyof TelegramSettings, unit: string, min: number) => (
    <span className="flex items-center gap-2 text-sm text-muted-foreground">
      <Input
        type="number"
        min={min}
        value={(draft[k] as number | undefined) ?? ""}
        onChange={(e) => setDraft({ ...draft, [k]: Number(e.target.value) })}
        className="w-28"
      />
      {unit}
    </span>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ClockIcon className="size-5 text-muted-foreground" /> Times and limits
        </CardTitle>
        <CardDescription>For this branch. Small changes don&rsquo;t send a message; these limits decide what is worth one.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="divide-y divide-border">
          <Field label="Send the daily report at" hint="Usually closing time. A time after midnight reports the day before.">
            {time("reportTime")}
          </Field>
          <Field label="Opening hours" hint="Till-offline, low stock and late-order alerts are only sent while you are open.">
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              {time("openFrom")} to {time("openUntil")}
            </span>
          </Field>
          <Field label="Cancelled order alert" hint="Tell me when one order cancelled is this much or more. 0 = every one.">
            {number("voidMinAmount", "ETB", 0)}
          </Field>
          <Field label="Many cancelled orders" hint="Tell me when one person cancels this many in a day. 0 = off.">
            {number("voidManyCount", "orders", 0)}
          </Field>
          <Field label="Expense alert" hint="Tell me when an expense is this much or more. 0 = every one.">
            {number("expenseMinAmount", "ETB", 0)}
          </Field>
          <Field label="Order waiting too long" hint="Only if staff mark orders as served.">
            {number("lateOrderMinutes", "minutes", 5)}
          </Field>
          <Field label="Till offline after" hint="How long a till can be quiet before you are told.">
            {number("deviceOfflineMinutes", "minutes", 10)}
          </Field>
          <Field label="Check the cleaning list at" hint="Tell managers and cleaners which cleaning jobs are not done yet today.">
            {time("housekeepingTime")}
          </Field>
          <Field label="Profit target" hint="At report time, mark today's profit as low when it is below this. 0 = only when there is a loss.">
            {number("profitMinMargin", "%", 0)}
          </Field>
          <Field label="Debt limit" hint="Tell me when one person owes more than this. 0 = off. People owing for 30 days are always reported.">
            {number("debtMaxAmount", "ETB", 0)}
          </Field>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <Button onClick={() => void save()} disabled={!changed || saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
          {changed ? (
            <Button variant="ghost" onClick={() => setDraft(settings)} disabled={saving}>
              Undo changes
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

export default function TelegramSettingsPage() {
  const [data, setData] = useState<TelegramOverview | null>(null);
  const [connecting, setConnecting] = useState<LinkKind | null>(null);
  const [connectLink, setConnectLink] = useState<ConnectLink | null>(null);
  const [connected, setConnected] = useState(false);
  const knownIds = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    const d = await Telegram.get();
    setData(d);
    return d;
  }, []);

  useEffect(() => {
    Telegram.get()
      .then(setData)
      .catch((e: unknown) => toast.error(friendlyError(e, "Couldn't load the Telegram settings.")));
  }, []);

  // While the connect window is open, look every few seconds for the new chat.
  useEffect(() => {
    if (!connecting || connected) return;
    const timer = setInterval(() => {
      load()
        .then((d) => {
          const fresh = d.links.find((l) => !knownIds.current.has(l.id) && l.kind === connecting && l.is_active);
          const relinked =
            connecting === "person" && d.links.some((l) => l.mine && l.is_active && !knownIds.current.has(`${l.id}:${l.created_at}`));
          if (fresh || relinked) {
            setConnected(true);
            toast.success("Telegram is connected");
            setTimeout(() => setConnecting(null), 1500);
          }
        })
        .catch(() => undefined);
    }, 3000);
    return () => clearInterval(timer);
  }, [connecting, connected, load]);

  const startConnect = async (kind: LinkKind) => {
    if (!data) return;
    // Remember what is there now, to spot the new chat.
    knownIds.current = new Set(data.links.flatMap((l) => [l.id, `${l.id}:${l.created_at}`]));
    setConnected(false);
    setConnectLink(null);
    setConnecting(kind);
    try {
      setConnectLink(await Telegram.connect(kind));
    } catch (e) {
      setConnecting(null);
      toast.error(friendlyError(e, "Couldn't make a Telegram link. Please try again."));
    }
  };

  const replace = (next: TelegramLink) =>
    setData((d) => (d ? { ...d, links: d.links.map((l) => (l.id === next.id ? next : l)) } : d));
  const removed = (id: string) =>
    setData((d) => (d ? { ...d, links: d.links.filter((l) => l.id !== id), me_link_id: d.me_link_id === id ? null : d.me_link_id } : d));
  const alertsFor = (kind: LinkKind) => data?.alerts.find((a) => a.kind === kind)?.alerts ?? [];

  const mine = data?.links.find((l) => l.mine) ?? null;
  const others = data?.links.filter((l) => l.kind === "person" && !l.mine) ?? [];
  const staffGroups = data?.links.filter((l) => l.kind === "staff_group") ?? [];
  const kitchenGroups = data?.links.filter((l) => l.kind === "kitchen_group") ?? [];
  const ready = !!data?.bot.ready && !!data.bot.username;

  const card = (l: TelegramLink) => (
    <LinkCard key={l.id} link={l} alerts={alertsFor(l.kind)} sections={data?.sections ?? []} onChange={replace} onRemoved={removed} />
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={<Link href="/dashboard/settings">Settings</Link>}
        title="Telegram"
        description="Sales reports and alerts on Telegram, for you and your staff. It's free and works on any phone."
      />

      <ConnectDialog
        kind={connecting}
        link={connectLink}
        connected={connected}
        onOpenChange={(open) => {
          if (!open) setConnecting(null);
        }}
      />

      {!data ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-72 rounded-card" />
          <Skeleton className="h-72 rounded-card" />
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          {!ready ? (
            <p className="flex gap-2 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning lg:col-span-2">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
              Telegram is not set up yet. The platform admin adds the bot first; then you can connect here.
            </p>
          ) : null}

          <div className="space-y-6">
            {data.can_connect_self ? (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <SendIcon className="size-5 text-muted-foreground" /> Your Telegram
                  </CardTitle>
                  <CardDescription>
                    {data.is_owner
                      ? "Your daily sales, cancelled orders, low stock and more, for every branch."
                      : `Alerts for ${data.branch?.name ?? "this branch"}, as far as your role allows.`}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {mine ? (
                    <>
                      {card(mine)}
                      <Button variant="ghost" size="sm" disabled={!ready} onClick={() => void startConnect("person")}>
                        Use another Telegram account
                      </Button>
                    </>
                  ) : (
                    <Button disabled={!ready} onClick={() => void startConnect("person")}>
                      <SendIcon /> Connect my Telegram
                    </Button>
                  )}
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <UsersIcon className="size-5 text-muted-foreground" /> Staff group
                </CardTitle>
                <CardDescription>
                  A Telegram group for {data.branch?.name ?? "this branch"}&rsquo;s waiters and cashiers: new QR orders and
                  &ldquo;Call waiter&rdquo; requests. Sales numbers never go here.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {staffGroups.map(card)}
                <Button variant={staffGroups.length ? "outline" : "default"} disabled={!ready} onClick={() => void startConnect("staff_group")}>
                  <PlusIcon /> {staffGroups.length ? "Add another group" : "Add to a group"}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ChefHatIcon className="size-5 text-muted-foreground" /> Kitchen and bar groups
                </CardTitle>
                <CardDescription>
                  What to make, the moment an order comes in from a phone or the QR code. A backup for the printer: if it
                  runs out of paper, the kitchen still sees the order.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {kitchenGroups.map(card)}
                <Button variant="outline" disabled={!ready} onClick={() => void startConnect("kitchen_group")}>
                  <PlusIcon /> Add a kitchen or bar group
                </Button>
              </CardContent>
            </Card>
          </div>

          <div className="space-y-6">
            <LimitsCard
              key={JSON.stringify(data.settings)}
              settings={data.settings}
              onSaved={(settings) => setData((d) => (d ? { ...d, settings } : d))}
            />

            {others.length ? (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <UsersIcon className="size-5 text-muted-foreground" /> Other people
                  </CardTitle>
                  <CardDescription>
                    Managers who connected their own Telegram. They only get what their role may see.
                    {data.is_owner ? " You can change or remove their alerts." : ""}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">{others.map(card)}</CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <MessageSquareTextIcon className="size-5 text-muted-foreground" /> Ask the bot
                </CardTitle>
                <CardDescription>In your own chat with the bot, type or tap:</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y divide-border">
                  {BOT_COMMANDS.map(([cmd, what]) => (
                    <li key={cmd} className="flex items-center justify-between gap-4 py-2 text-sm">
                      <code className="font-semibold text-primary">{cmd}</code>
                      <span className="text-right text-muted-foreground">{what}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
