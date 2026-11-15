"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangleIcon, CheckCircle2Icon, PrinterIcon, TableIcon, WalletCardsIcon } from "@/components/icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { CafeQrCard } from "@/components/tables/CafeQrCard";
import { GuestPageCard } from "@/components/guest-page/GuestPageCard";
import { QrOrdering } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import type { QrSettings, QrSettingsResponse } from "@/lib/qr";

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-4 py-3">
      <span className="min-w-0">
        <span className="block font-medium text-foreground">{title}</span>
        {hint ? <span className="block text-sm text-muted-foreground">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

export default function QrOrderingSettingsPage() {
  const [data, setData] = useState<QrSettingsResponse | null>(null);
  const [draft, setDraft] = useState<QrSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);

  useEffect(() => {
    QrOrdering.get()
      .then((d: QrSettingsResponse) => {
        setData(d);
        setDraft(d.settings);
      })
      .catch((e: unknown) => toast.error(friendlyError(e, "Couldn't load QR ordering settings.")));
  }, []);

  const save = async (patch: Partial<QrSettings>) => {
    if (!draft) return;
    const prev = draft;
    setDraft({ ...draft, ...patch });
    setSaving(true);
    try {
      const saved = await QrOrdering.update(patch);
      setDraft(saved);
      toast.success("Saved");
    } catch (e) {
      setDraft(prev);
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const testTicket = async (section: string, name: string) => {
    setTesting(section);
    try {
      await QrOrdering.testTicket(section);
      toast.success(`Sent a test ticket for ${name}. It prints on the till that's online.`);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't send the test ticket."));
    } finally {
      setTesting(null);
    }
  };

  const hours = draft?.orderingHours ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={<Link href="/dashboard/settings">Settings</Link>}
        title="QR ordering"
        description="Guests scan your café's QR code, choose their table, order, and follow their order on their phone."
        action={
          <Button variant="outline" asChild>
            <Link href="/dashboard/tables">
              <TableIcon /> Tables guests can choose
            </Link>
          </Button>
        }
      />

      {!draft || !data ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-80 rounded-card" />
          <Skeleton className="h-80 rounded-card" />
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="lg:col-span-2">
            <GuestPageCard
              data={data}
              onData={(next) => {
                setData(next);
                setDraft(next.settings);
              }}
            />
          </div>
          <div className="lg:col-span-2">
            <CafeQrCard
              cafeName={data.settings.displayName || data.branch.name}
              qr={data.cafe_qr}
              onChanged={(qr) => setData({ ...data, cafe_qr: qr })}
            />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Guest ordering</CardTitle>
              <CardDescription>QR orders go to the same list as waiter orders and print the same way.</CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-border">
              <Row title="Let guests order from their phone" hint="Off: the QR code only shows the menu.">
                <Switch checked={draft.enabled} disabled={saving} onCheckedChange={(v) => void save({ enabled: v })} />
              </Row>
              <Row title="Print QR orders automatically" hint="Each item prints on its section's printer, like a waiter order.">
                <Switch checked={draft.autoPrint} disabled={saving} onCheckedChange={(v) => void save({ autoPrint: v })} />
              </Row>
              <Row title="A cashier accepts each order first" hint="The order prints when a cashier accepts it.">
                <Switch
                  checked={draft.requireCashierAccept}
                  disabled={saving}
                  onCheckedChange={(v) => void save({ requireCashierAccept: v })}
                />
              </Row>
              <Row title="Show prices on the guest menu">
                <Switch checked={draft.showPrices} disabled={saving} onCheckedChange={(v) => void save({ showPrices: v })} />
              </Row>
              <Row title="Let guests add notes" hint="For example “No sugar” or “Extra hot”.">
                <Switch checked={draft.allowNotes} disabled={saving} onCheckedChange={(v) => void save({ allowNotes: v })} />
              </Row>
              <Row title="Most items in one order" hint="Stops very big orders made by mistake.">
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={draft.maxItemsPerOrder}
                  onChange={(e) => setDraft({ ...draft, maxItemsPerOrder: Number(e.target.value) })}
                  onBlur={() => void save({ maxItemsPerOrder: draft.maxItemsPerOrder })}
                  className="w-24"
                />
              </Row>
              <div className="space-y-3 py-3">
                <Row title="Only take table orders at set times">
                  <Switch
                    checked={hours != null}
                    disabled={saving}
                    onCheckedChange={(v) => void save({ orderingHours: v ? { open: "07:00", close: "22:00" } : null })}
                  />
                </Row>
                {hours ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    From
                    <Input
                      type="time"
                      value={hours.open}
                      onChange={(e) => setDraft({ ...draft, orderingHours: { ...hours, open: e.target.value } })}
                      onBlur={() => void save({ orderingHours: hours })}
                      className="w-32"
                    />
                    to
                    <Input
                      type="time"
                      value={hours.close}
                      onChange={(e) => setDraft({ ...draft, orderingHours: { ...hours, close: e.target.value } })}
                      onBlur={() => void save({ orderingHours: hours })}
                      className="w-32"
                    />
                  </div>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <WalletCardsIcon className="size-5 text-muted-foreground" /> How guests pay
                </CardTitle>
                <CardDescription>Choose when guests pay for what they order from their phone.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {[
                  {
                    payFirst: false,
                    title: "At the counter, after eating",
                    hint: "Orders go to the kitchen straight away. Guests pay the cashier when they're ready.",
                  },
                  {
                    payFirst: true,
                    title: "Online, before ordering",
                    hint: "Guests pay on their phone first. The order reaches the kitchen only once it's paid.",
                  },
                ].map((o) => {
                  const on = draft.payFirst === o.payFirst;
                  // No online payment service yet: paying first can't be chosen.
                  const notReady = o.payFirst && data.pay_first_available === false;
                  return (
                    <button
                      key={String(o.payFirst)}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={saving || notReady}
                      onClick={() => !on && void save({ payFirst: o.payFirst })}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60",
                        on ? "border-primary bg-highlight/30 ring-1 ring-primary" : "border-border hover:bg-row-hover",
                      )}>
                      <span
                        aria-hidden
                        className={cn(
                          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border-2",
                          on ? "border-primary" : "border-muted-foreground/40",
                        )}>
                        {on ? <span className="size-2 rounded-full bg-primary" /> : null}
                      </span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                          {o.title}
                          {notReady ? (
                            <Badge variant="secondary">Not ready yet</Badge>
                          ) : o.payFirst ? (
                            <Badge variant="warning">Test payments</Badge>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block text-sm text-muted-foreground">
                          {notReady ? "Paying online is not ready yet. Guests order now and pay at the counter." : o.hint}
                        </span>
                      </span>
                    </button>
                  );
                })}
                {draft.payFirst ? (
                  <p className="flex gap-2 rounded-xl bg-warning-soft px-3.5 py-3 text-sm text-warning">
                    <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                    Payments are only a test for now: guests see a test payment page and no real money is taken. Connect a real payment service before taking real orders.
                  </p>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <PrinterIcon className="size-5 text-muted-foreground" /> Where QR orders print
                </CardTitle>
                <CardDescription>
                  Each section prints on its own printer. Change printers on the till under Printer settings.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y divide-border">
                  {data.sections.map((s) => (
                    <li key={s.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <span className="min-w-0">
                        <span className="block font-medium text-foreground">{s.name}</span>
                        {s.routed ? (
                          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <CheckCircle2Icon className="size-3.5 text-success" /> {s.printer}
                          </span>
                        ) : (
                          <span className="flex items-start gap-1.5 text-sm text-warning">
                            <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
                            Section &lsquo;{s.name}&rsquo; has no printer, so its orders will print on the main printer.
                          </span>
                        )}
                      </span>
                      <Button variant="outline" size="sm" disabled={testing === s.key} onClick={() => void testTicket(s.key, s.name)}>
                        Print a test QR ticket
                      </Button>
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
