"use client";

import { useEffect, useState } from "react";
import { toast } from "@/lib/i18n/toast";
import { AlertTriangleIcon, CheckCircle2Icon, KeyRoundIcon, SendIcon } from "@/components/icons";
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

// Platform › Telegram bot: the one bot every business's alerts come from.
// The token is saved encrypted on the server and never sent back.

type BotStatus = {
  enabled: boolean;
  token_saved: boolean;
  token_hint: string;
  token_source: "dashboard" | "env" | null;
  unreadable: boolean;
  bot: { id: number; username: string; name: string } | null;
  mode: "webhook" | "polling" | null;
  webhook_url: string | null;
  last_error: string | null;
  checked_at: string | null;
  public_api_url: string | null;
};

const load = () => apiFetch<{ data: BotStatus }>("/platform/telegram").then((d) => d.data);

export default function TelegramBotPage() {
  const [data, setData] = useState<BotStatus | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"save" | "toggle" | "test" | null>(null);
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    load()
      .then(setData)
      .catch((e: unknown) => toast.error(friendlyError(e, "Couldn't load the Telegram settings.")));
  }, []);

  const put = async (body: { token?: string; enabled?: boolean }, kind: "save" | "toggle") => {
    setBusy(kind);
    setTest(null);
    try {
      const res = await apiFetch<{ data: BotStatus }>("/platform/telegram", { method: "PUT", body: JSON.stringify(body) });
      setData(res.data);
      setToken("");
      toast.success(kind === "toggle" ? (body.enabled ? "Telegram alerts are on" : "Telegram alerts are off") : "Saved");
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const runTest = async () => {
    setBusy("test");
    setTest(null);
    try {
      const res = await apiFetch<{ data: { ok: boolean; message: string } }>("/platform/telegram/test", { method: "POST" });
      setTest(res.data);
      setData(await load());
    } catch (e) {
      setTest({ ok: false, message: friendlyError(e, "Couldn't run the test.") });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform"
        title="Telegram bot"
        description="One bot sends every business its alerts and reports. Owners connect to it from Settings → Telegram."
      />

      {!data ? (
        <Skeleton className="h-80 rounded-card" />
      ) : (
        <div className="grid gap-6">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle className="flex flex-wrap items-center gap-2">
                    <SendIcon className="size-5 text-muted-foreground" />
                    {data.bot ? `@${data.bot.username}` : "Bot"}
                    {data.unreadable ? (
                      <Badge variant="destructive">Enter the token again</Badge>
                    ) : data.enabled && data.token_saved ? (
                      <Badge variant="success">On</Badge>
                    ) : data.token_saved ? (
                      <Badge variant="secondary">Off</Badge>
                    ) : (
                      <Badge variant="muted">Not set up</Badge>
                    )}
                  </CardTitle>
                  <CardDescription className="mt-1">
                    {data.mode === "webhook"
                      ? "Telegram sends messages straight to this server."
                      : data.mode === "polling"
                        ? "This server asks Telegram for new messages every few seconds (no public https address is set)."
                        : "Not connected to Telegram yet."}
                  </CardDescription>
                </div>
                <label className="flex items-center gap-3 text-sm font-medium text-foreground">
                  Send Telegram alerts
                  <Switch
                    checked={data.enabled}
                    disabled={busy != null || (!data.enabled && !data.token_saved)}
                    onCheckedChange={(v) => void put({ enabled: v }, "toggle")}
                    aria-label="Send Telegram alerts"
                  />
                </label>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              {data.last_error ? (
                <p className="flex gap-2 rounded-xl bg-destructive-soft px-3.5 py-3 text-sm text-destructive">
                  <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                  {data.last_error}
                </p>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="tg-token">Bot token</Label>
                <div className="flex flex-wrap gap-2">
                  <Input
                    id="tg-token"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder={
                      data.token_saved
                        ? `Saved${data.token_hint ? ` ••••${data.token_hint}` : ""}${data.token_source === "env" ? " (from the server settings)" : ""} — leave blank to keep`
                        : "123456789:AAH…"
                    }
                    className="max-w-md"
                  />
                  <Button onClick={() => void put({ token: token.trim() }, "save")} disabled={busy != null || !token.trim()}>
                    {busy === "save" ? "Saving…" : "Save"}
                  </Button>
                  <Button variant="outline" onClick={() => void runTest()} disabled={busy != null || !data.token_saved}>
                    {busy === "test" ? "Testing…" : "Test connection"}
                  </Button>
                </div>
              </div>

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

              <div className="space-y-2 rounded-xl bg-muted/60 px-4 py-3 text-sm">
                <p className="font-medium text-foreground">How to make the bot (5 minutes)</p>
                <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                  <li>
                    In Telegram, open <b className="text-foreground">@BotFather</b> and send <code>/newbot</code>.
                  </li>
                  <li>Give it a name (for example “QR Café”) and a username ending in “bot”.</li>
                  <li>BotFather sends a token. Paste it above and press Save, then Test connection.</li>
                  <li>
                    So the bot can read “/start” in groups, send BotFather <code>/setprivacy</code>, pick the bot and choose{" "}
                    <b className="text-foreground">Enable</b> (it then only sees commands, not chat).
                  </li>
                </ol>
              </div>

              <p className="flex items-start gap-2 text-xs text-muted-foreground">
                <KeyRoundIcon className="mt-px size-4 shrink-0" />
                {data.public_api_url?.startsWith("https://")
                  ? `Telegram reaches this server at ${data.public_api_url}/public/telegram/webhook.`
                  : "Set the public https address under Online payments so Telegram can reach this server directly. Until then, the server asks Telegram for messages itself, which works too."}{" "}
                The token is stored encrypted and never shown again.
              </p>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
