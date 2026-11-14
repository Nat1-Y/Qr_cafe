"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { ArrowLeftIcon, CopyIcon, EyeIcon, EyeOffIcon, ShieldCheckIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthSplitLayout } from "@/components/auth-split-layout";
import { adminLogin } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";

type Step = { kind: "password" } | { kind: "code" } | { kind: "setup"; secret: string; otpauthUrl: string };

/** "JBSWY3DPEHPK3PXP…" → "JBSW Y3DP EHPK …", easier to type into an app by hand. */
const grouped = (secret: string) => secret.replace(/(.{4})/g, "$1 ").trim();

/**
 * The platform admin's own sign-in (/admin): password, then the 6-digit code
 * from an authenticator app. The first time, it shows a QR code to set the
 * app up. Not linked from anywhere: only the platform team uses it.
 */
export function AdminSignIn() {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: "password" });
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);

  async function onPassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const next = await adminLogin(username.trim(), password);
      if (next.kind === "done") return router.push("/dashboard/overview");
      setStep(next);
      setCode("");
      setTimeout(() => codeRef.current?.focus(), 50);
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't sign in. Please try again."));
    }
    setLoading(false);
  }

  async function onCode(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const next = await adminLogin(username.trim(), password, code.replace(/\s/g, ""));
      if (next.kind === "done") {
        toast.success("Signed in");
        router.push("/dashboard/overview");
        return;
      }
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't sign in. Please try again."));
      setCode("");
      codeRef.current?.focus();
    }
    setLoading(false);
  }

  function back() {
    setStep({ kind: "password" });
    setCode("");
    setPassword("");
  }

  async function copySecret(secret: string) {
    try {
      await navigator.clipboard.writeText(secret);
      toast.success("Key copied");
    } catch {
      toast.error("Couldn't copy. Please type the key instead.");
    }
  }

  return (
    <AuthSplitLayout
      headline="Platform admin"
      subline="For the NYT team only. Business owners and staff, please use your business's own sign-in page.">
      {step.kind === "password" ? (
        <>
          <div className="mb-8">
            <span className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1 text-meta font-semibold text-primary">
              <ShieldCheckIcon className="size-3.5" />
              Platform admin
            </span>
            <h1 className="text-title text-foreground">Sign in</h1>
            <p className="mt-1 text-sm text-muted-foreground">Use your platform admin account.</p>
          </div>

          <form onSubmit={onPassword} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                className="h-11"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  className="h-11 pr-12"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute top-1/2 right-1.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  tabIndex={-1}>
                  {showPassword ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
                </button>
              </div>
            </div>
            <Button type="submit" size="charge" className="w-full" disabled={loading}>
              {loading ? "Checking…" : "Next"}
            </Button>
          </form>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={back}
            className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
            <ArrowLeftIcon className="size-4" />
            Back
          </button>

          {step.kind === "setup" ? (
            <div className="mb-6">
              <h1 className="text-title text-foreground">Set up your sign-in code</h1>
              <ol className="mt-3 space-y-1.5 text-sm text-muted-foreground">
                <li>1. Open an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or Authy).</li>
                <li>2. Add an account and scan this QR code.</li>
                <li>3. Type the 6-digit code the app shows.</li>
              </ol>
              <div className="mt-5 flex justify-center rounded-2xl bg-white p-5 shadow-soft">
                <QRCodeSVG value={step.otpauthUrl} size={184} marginSize={0} level="M" />
              </div>
              <p className="mt-4 text-xs text-muted-foreground">Can&apos;t scan? Type this key into the app:</p>
              <button
                type="button"
                onClick={() => copySecret(step.secret)}
                className="mt-1.5 flex w-full items-center justify-between gap-3 rounded-xl bg-muted/60 px-3 py-2.5 text-left font-mono text-sm tracking-wide text-foreground hover:bg-muted">
                <span className="break-all">{grouped(step.secret)}</span>
                <CopyIcon className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </div>
          ) : (
            <div className="mb-8">
              <h1 className="text-title text-foreground">Enter your code</h1>
              <p className="mt-1 text-sm text-muted-foreground">Open your authenticator app and type the 6-digit code for QR Cafe Admin.</p>
            </div>
          )}

          <form onSubmit={onCode} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="code">6-digit code</Label>
              <Input
                id="code"
                ref={codeRef}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                className="h-12 text-center font-mono text-xl tracking-[0.4em]"
                required
              />
            </div>
            <Button type="submit" size="charge" className="w-full" disabled={loading || code.length !== 6}>
              {loading ? "Signing in…" : "Sign in"}
            </Button>
          </form>
          <p className="mt-6 text-xs text-muted-foreground">
            Lost your phone? Ask whoever runs the server to reset your sign-in code.
          </p>
        </>
      )}
    </AuthSplitLayout>
  );
}
