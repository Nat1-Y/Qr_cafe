"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";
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
import { TransferAccountsCard } from "@/components/guest-page/TransferAccountsCard";
import { QrOrdering } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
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
                <CardDescription>
                  Guests pay online on their phone before ordering. An order reaches the kitchen only once it&rsquo;s paid,
                  and it prints straight away: no cashier has to accept it.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.payments.ready ? (
                  <ul className="flex flex-wrap gap-2" aria-label="Ways to pay">
                    {data.payments.options.map((o) => (
                      <li key={o.id}>
                        <Badge variant={data.payments.test_only ? "warning" : "success"}>
                          <CheckCircle2Icon className="size-3.5" /> {o.name}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {data.payments.counter ? (
                  <p className="flex gap-2 rounded-xl bg-warning-soft px-3.5 py-3 text-sm text-warning">
                    <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                    &ldquo;Pay at the counter&rdquo; is on for testing: guests can order without paying first, and the cashier
                    collects at the Till.
                  </p>
                ) : null}
                {!data.payments.ready ? (
                  <p className="flex gap-2 rounded-xl bg-warning-soft px-3.5 py-3 text-sm text-warning">
                    <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                    No way to pay is set up yet, so guests can&rsquo;t order from their phones. Add your telebirr number or CBE
                    account under Pay by transfer, or the platform team switches on Chapa or EthSwitch for your café.
                  </p>
                ) : data.payments.test_only ? (
                  <p className="flex gap-2 rounded-xl bg-warning-soft px-3.5 py-3 text-sm text-warning">
                    <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                    Test payments only: guests see a test payment page and no real money is taken. Don&rsquo;t take real
                    orders until you add an account under Pay by transfer, or Chapa or EthSwitch is switched on.
                  </p>
                ) : data.payments.options.some((o) => o.id !== "counter") ? (
                  <p className="text-sm text-muted-foreground">
                    The money shows under Customer payments. Paid orders print on each section&rsquo;s printer automatically.
                  </p>
                ) : null}
              </CardContent>
            </Card>

            <TransferAccountsCard
              accounts={data.transfer_accounts}
              onSaved={(transfer_accounts, payments) => setData({ ...data, transfer_accounts, payments })}
            />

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
