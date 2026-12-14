"use client";

import { t } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { toast } from "@/lib/i18n/toast";
import { AlertTriangleIcon, CheckCircle2Icon, KeyRoundIcon, ReceiptTextIcon, WalletCardsIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { PageHeader } from "@/components/page-header";
import { apiFetch } from "@/lib/api";
import { friendlyError } from "@/lib/errors";

// Platform › Online payments: the gateways guests pay through before their
// QR order goes in (Chapa, EthSwitch). Keys are saved on the server,
// encrypted; this page never receives a saved secret back — only whether
// one is saved and its last 4 characters.

type GatewayField = {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  placeholder?: string;
  help?: string;
  /** Plain fields only; secrets always come back as null. */
  value: string | null;
  saved: boolean;
  hint: string;
};

type Gateway = {
  id: "chapa" | "ethswitch";
  name: string;
  description: string;
  enabled: boolean;
  complete: boolean;
  ready: boolean;
  unreadable: boolean;
  mode: "test" | "live" | null;
  updated_at: string | null;
  notice_urls: { webhook: string; callback: string } | null;
  fields: GatewayField[];
};

type GatewaysResponse = {
  public_api_url: string | null;
  /** TESTING ONLY: guests may order now and pay at the counter. */
  counter: { enabled: boolean };
  gateways: Gateway[];
};

const load = () => apiFetch<{ data: GatewaysResponse }>("/platform/payment-gateways").then((d) => d.data);

function StatusBadge({ g }: { g: Gateway }) {
  if (g.unreadable) return <Badge variant="destructive">Enter the keys again</Badge>;
  if (g.ready) return <Badge variant="success">On</Badge>;
  if (!g.complete) return <Badge variant="muted">Not set up</Badge>;
  return <Badge variant="secondary">Off</Badge>;
}

function GatewayCard({ gateway, onSaved }: { gateway: Gateway; onSaved: (next: GatewaysResponse) => void }) {
  // Plain fields start from what's saved; secret fields start empty (blank =
  // keep). The card is remounted after each save (see its key), so this
  // always starts from the saved settings.
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(gateway.fields.map((f) => [f.key, f.secret ? "" : (f.value ?? "")])),
  );
  const [busy, setBusy] = useState<"save" | "toggle" | "test" | null>(null);
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);

  const changed = gateway.fields.some((f) => (f.secret ? draft[f.key] !== "" : draft[f.key] !== (f.value ?? "")));

  const put = async (body: { enabled?: boolean; fields?: Record<string, string> }, kind: "save" | "toggle") => {
    setBusy(kind);
    setTest(null);
    try {
      const res = await apiFetch<{ data: GatewaysResponse }>(`/platform/payment-gateways/${gateway.id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      onSaved(res.data);
      toast.success(kind === "toggle" ? (body.enabled ? `${gateway.name} is on` : `${gateway.name} is off`) : "Saved");
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const save = () => {
    const fields: Record<string, string> = {};
    for (const f of gateway.fields) {
      const v = (draft[f.key] ?? "").trim();
      // A blank secret keeps the saved one.
      if (f.secret && !v) continue;
      if (!f.secret && v === (f.value ?? "")) continue;
      fields[f.key] = v;
    }
    void put({ fields }, "save");
  };

  const runTest = async () => {
    setBusy("test");
    setTest(null);
    try {
      const res = await apiFetch<{ data: { ok: boolean; message: string } }>(`/platform/payment-gateways/${gateway.id}/test`, {
        method: "POST",
      });
      setTest(res.data);
    } catch (e) {
      setTest({ ok: false, message: friendlyError(e, "Couldn't run the test.") });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex flex-wrap items-center gap-2">
              {gateway.name}
              <StatusBadge g={gateway} />
              {gateway.mode === "test" ? <Badge variant="warning">Test key</Badge> : null}
              {gateway.mode === "live" ? <Badge variant="info">Live key</Badge> : null}
            </CardTitle>
            <CardDescription className="mt-1">{gateway.description}</CardDescription>
          </div>
          <label className="flex items-center gap-3 text-sm font-medium text-foreground">
            Guests can pay with {gateway.name}
            <Switch
              checked={gateway.enabled}
              disabled={busy != null || (!gateway.enabled && !gateway.complete)}
              onCheckedChange={(v) => void put({ enabled: v }, "toggle")}
              aria-label={t("Guests can pay with {name}", { name: gateway.name })}
            />
          </label>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {gateway.unreadable ? (
          <p className="flex gap-2 rounded-xl bg-destructive-soft px-3.5 py-3 text-sm text-destructive">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            The saved keys can&rsquo;t be read any more (the server&rsquo;s secret changed). Enter them again and save.
          </p>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          {gateway.fields.map((f) => {
            const id = `${gateway.id}-${f.key}`;
            return (
              <div key={f.key} className="space-y-1.5">
                <Label htmlFor={id}>
                  {f.label}
                  {f.required ? null : <span className="font-normal text-muted-foreground"> (optional)</span>}
                </Label>
                <Input
                  id={id}
                  type={f.secret ? "password" : "text"}
                  autoComplete="off"
                  spellCheck={false}
                  value={draft[f.key] ?? ""}
                  placeholder={
                    f.secret && f.saved ? `Saved${f.hint ? ` ••••${f.hint}` : ""} — leave blank to keep` : (f.placeholder ?? "")
                  }
                  onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                />
                {f.help ? <p className="text-xs text-muted-foreground">{f.help}</p> : null}
              </div>
            );
          })}
        </div>

        {gateway.notice_urls ? (
          <div className="space-y-1.5 rounded-xl bg-muted/60 px-3.5 py-3 text-sm">
            <p className="font-medium text-foreground">{t("Give {name} these addresses for payment notices", { name: gateway.name })}</p>
            {gateway.id === "chapa" ? (
              <p className="text-muted-foreground">
                Webhook URL: <code className="break-all text-foreground">{gateway.notice_urls.webhook}</code>
              </p>
            ) : (
              <p className="text-muted-foreground">
                Callback URL: <code className="break-all text-foreground">{gateway.notice_urls.callback}</code>
              </p>
            )}
          </div>
        ) : null}

        {test ? (
          <p
            role="status"
            className={
              test.ok
                ? "flex gap-2 rounded-xl bg-success-soft px-3.5 py-3 text-sm text-success"
                : "flex gap-2 rounded-xl bg-destructive-soft px-3.5 py-3 text-sm text-destructive"
            }>
            {test.ok ? <CheckCircle2Icon className="mt-0.5 size-4 shrink-0" /> : <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />}
            {test.message}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={save} disabled={busy != null || !changed}>
            {busy === "save" ? "Saving…" : "Save"}
          </Button>
          <Button variant="outline" onClick={() => void runTest()} disabled={busy != null || changed}>
            {busy === "test" ? "Testing…" : "Test connection"}
          </Button>
          {changed ? <span className="text-xs text-muted-foreground">Save first, then test.</span> : null}
        </div>
      </CardContent>
    </Card>
  );
}

export default function PaymentGatewaysPage() {
  const [data, setData] = useState<GatewaysResponse | null>(null);
  const [apiUrl, setApiUrl] = useState("");
  const [savingUrl, setSavingUrl] = useState(false);

  useEffect(() => {
    load()
      .then((d) => {
        setData(d);
        setApiUrl(d.public_api_url ?? "");
      })
      .catch((e: unknown) => toast.error(friendlyError(e, "Couldn't load the payment settings.")));
  }, []);

  const saveUrl = async () => {
    setSavingUrl(true);
    try {
      const res = await apiFetch<{ data: GatewaysResponse }>("/platform/payment-gateways-settings", {
        method: "PUT",
        body: JSON.stringify({ public_api_url: apiUrl.trim() || null }),
      });
      setData(res.data);
      setApiUrl(res.data.public_api_url ?? "");
      toast.success("Saved");
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setSavingUrl(false);
    }
  };

  const [savingCounter, setSavingCounter] = useState(false);
  const setCounter = async (enabled: boolean) => {
    setSavingCounter(true);
    try {
      const res = await apiFetch<{ data: GatewaysResponse }>("/platform/payment-gateways-settings", {
        method: "PUT",
        body: JSON.stringify({ counter_enabled: enabled }),
      });
      setData(res.data);
      toast.success(enabled ? "Pay at the counter is on" : "Pay at the counter is off");
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setSavingCounter(false);
    }
  };

  const anyOn = (data?.gateways.some((g) => g.ready) ?? false) || Boolean(data?.counter.enabled);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform"
        title="Online payments"
        description="Guests pay on their phone before their QR order goes to the kitchen. Switch on Chapa, EthSwitch or both; with both on, guests choose."
      />

      {!data ? (
        <div className="grid gap-6">
          <Skeleton className="h-40 rounded-card" />
          <Skeleton className="h-72 rounded-card" />
        </div>
      ) : (
        <div className="grid gap-6">
          {!anyOn ? (
            <p className="flex gap-2 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
              No payment gateway is on, so guests can&rsquo;t order from their phones yet.
            </p>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRoundIcon className="size-5 text-muted-foreground" /> Payment notices address
              </CardTitle>
              <CardDescription>
                The public address of this system&rsquo;s API, so the gateways can tell it the moment a guest has paid.
                For example https://api.yourcafe.et/api. Without it, payments are still confirmed when the guest comes
                back to the page, and by a check every 20 seconds.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-2">
              <Input
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="https://api.example.et/api"
                className="max-w-md"
                aria-label="API public address"
              />
              <Button
                variant="outline"
                onClick={() => void saveUrl()}
                disabled={savingUrl || apiUrl.trim() === (data.public_api_url ?? "")}>
                {savingUrl ? "Saving…" : "Save"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle className="flex flex-wrap items-center gap-2">
                    <ReceiptTextIcon className="size-5 text-muted-foreground" /> Pay at the counter
                    <Badge variant="warning">For testing</Badge>
                    {data.counter.enabled ? <Badge variant="success">On</Badge> : <Badge variant="secondary">Off</Badge>}
                  </CardTitle>
                  <CardDescription className="mt-1">
                    Guests can send their order without paying first; it goes to the kitchen straight away and the cashier
                    takes the money at the Till. Use it only for testing, and switch it off before going live.
                  </CardDescription>
                </div>
                <label className="flex items-center gap-3 text-sm font-medium text-foreground">
                  Offer &ldquo;Pay at the counter&rdquo;
                  <Switch
                    checked={data.counter.enabled}
                    disabled={savingCounter}
                    onCheckedChange={(v) => void setCounter(v)}
                    aria-label="Offer pay at the counter"
                  />
                </label>
              </div>
            </CardHeader>
          </Card>

          {data.gateways.map((g) => (
            <GatewayCard key={`${g.id}:${g.updated_at ?? ""}`} gateway={g} onSaved={setData} />
          ))}

          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <WalletCardsIcon className="mt-px size-4 shrink-0" />
            Keys are stored encrypted and are never shown again after saving. Every change is recorded in Activity history
            (without the keys).
          </p>
        </div>
      )}
    </div>
  );
}
