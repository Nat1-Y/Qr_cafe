"use client";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  WifiOff,
  RefreshCw,

  Loader2,
  QrCode,
  X,
} from "@/components/icons";
import { Scanner, type IDetectedBarcode } from "@yudiel/react-qr-scanner";
import { enrollDevice, isDeviceEnrolled, setUpMyPhone, waiterCodeFrom } from "@/lib/waiter/device";
import { AuthSplitLayout } from "@/components/auth-split-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/errors";
import { useWaiterAuth } from "@/components/waiter/auth-context";
import { getWaiterUser } from "@/lib/waiter/auth";

/**
 * Enrollment QR codes encode the branch's plain enrollment code. Tolerate a
 * JSON wrapper ({ "code": "..." }) too, in case the admin format evolves.
 */
function extractCode(raw: string): string {
  const trimmed = raw.trim();
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed.code === "string") return parsed.code.trim();
  } catch {
    /* not JSON — treat as a bare code */
  }
  return trimmed;
}

/**
 * First-run screen for the waiter portal. The operator pastes the reusable
 * enrollment code minted by an owner/platform admin for a specific branch;
 * redeeming it stores a long-lived device token in localStorage that pins all
 * subsequent traffic to that branch.
 */
export default function EnrollPage() {
  const router = useRouter();
  const { logout } = useWaiterAuth();
  const [code, setCode] = useState("");
  const [deviceName, setDeviceName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  // Setting the phone up from a waiter's own sign-in QR.
  const [settingUp, setSettingUp] = useState(false);

  const [isOnline, setIsOnline] = useState(true);
  const [checkingConn, setCheckingConn] = useState(false);

  const checkConnection = useCallback(() => {
    setCheckingConn(true);
    setIsOnline(typeof navigator === "undefined" ? true : navigator.onLine);
    setCheckingConn(false);
  }, []);

  // A waiter's own sign-in QR: set the phone up for them, then only the PIN.
  const setUpFromCode = useCallback(
    async (personal: string) => {
      setSettingUp(true);
      setError(null);
      try {
        const me = await setUpMyPhone(personal);
        // Someone else was signed in on this phone: it is this waiter's now.
        const signedIn = getWaiterUser();
        if (signedIn && signedIn.id !== me.id) logout();
        router.replace("/waiter/login");
      } catch (err: any) {
        setError(friendlyError(err, "This QR code is old or was already used. Ask your manager for a new one."));
        setSettingUp(false);
      }
    },
    [router, logout],
  );

  useEffect(() => {
    // Opened from a waiter's own sign-in QR (the code is after the #). This
    // wins even on a phone that is already set up: it becomes their phone.
    const personal = waiterCodeFrom(window.location.href);
    if (personal) {
      // Not left in the address: the code works once anyway.
      window.history.replaceState(window.history.state, "", window.location.pathname);
      void setUpFromCode(personal);
    } else if (isDeviceEnrolled()) {
      // Already enrolled? Skip straight to login.
      router.replace("/waiter/login");
      return;
    }
    checkConnection();
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [checkConnection, router, setUpFromCode]);

  const submitCode = useCallback(
    async (rawCode: string) => {
      if (submitting) return;
      const trimmed = rawCode.trim();
      if (!trimmed) {
        setError("Enter the setup code.");
        return;
      }

      setSubmitting(true);
      setError(null);
      try {
        await enrollDevice(trimmed, deviceName);
        router.replace("/waiter/login");
      } catch (err: any) {
        setError(friendlyError(err, "That code didn't work. Check it and try again."));
      } finally {
        setSubmitting(false);
      }
    },
    [submitting, deviceName, router],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitCode(code);
  };

  // A successful scan fills the code and immediately redeems it — the operator
  // just points the camera at the QR shown in the admin dashboard.
  const handleScan = useCallback(
    (results: IDetectedBarcode[]) => {
      const raw = results?.[0]?.rawValue;
      if (!raw) return;
      setScanning(false);
      // A waiter's own sign-in QR, scanned here instead of with the camera app.
      const personal = waiterCodeFrom(raw);
      if (personal) {
        void setUpFromCode(personal);
        return;
      }
      const scanned = extractCode(raw).toUpperCase();
      setCode(scanned);
      submitCode(scanned);
    },
    [submitCode, setUpFromCode],
  );

  if (settingUp) {
    return (
      <AuthSplitLayout headline="Setting up your phone…" subline="Then type your PIN. That's all.">
        <div role="status" className="flex flex-col items-center gap-4 py-16 text-center text-muted-foreground">
          <Loader2 className="size-8 animate-spin text-primary" />
          <p className="text-base">Setting up your phone…</p>
        </div>
      </AuthSplitLayout>
    );
  }

  return (
    <AuthSplitLayout
      headline="Link this phone or tablet to its branch."
      subline="You only do this once. Ask your manager for the QR code or setup code.">
      {!isOnline && (
        <div className="mb-6 flex items-start gap-3 rounded-card bg-destructive-soft px-4 py-3 text-destructive">
          <WifiOff className="mt-0.5 size-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">No internet</p>
            <p className="mt-0.5 text-meta">Setting up needs internet. Connect and try again.</p>
          </div>
          <button
            onClick={checkConnection}
            disabled={checkingConn}
            className="flex size-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-destructive/10 disabled:opacity-50"
            title="Try again"
            aria-label="Try again">
            <RefreshCw className={`size-4 ${checkingConn ? "animate-spin" : ""}`} />
          </button>
        </div>
      )}

      <div className="mb-8">
        <p className="eyebrow mb-1">First-time setup</p>
        <h1 className="text-title text-foreground">Set up this device</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Scan the QR code from your manager, or type the setup code.
        </p>
      </div>

      {scanning ? (
        <div className="mb-5 space-y-3">
          <div className="overflow-hidden rounded-card bg-ink">
            <Scanner
              onScan={handleScan}
              onError={() =>
                setError(
                  "Can't open the camera. Allow the camera, or type the code.",
                )
              }
              formats={["qr_code"]}
              components={{ finder: true }}
              styles={{ container: { width: "100%" } }}
            />
          </div>
          <Button type="button" variant="outline" className="w-full" onClick={() => setScanning(false)}>
            <X />
            Cancel scan
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          size="lg"
          className="mb-5 w-full"
          onClick={() => {
            setError(null);
            setScanning(true);
          }}
          disabled={submitting}>
          <QrCode />
          Scan QR code
        </Button>
      )}

      {!scanning && (
        <div className="mb-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-border" />
          <span className="text-meta text-muted-foreground">or type the code</span>
          <div className="h-px flex-1 bg-border" />
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="enrollment-code">Setup code</Label>
          <Input
            id="enrollment-code"
            type="text"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              if (error) setError(null);
            }}
            placeholder="A1B2C3D4E5F6"
            className="h-12 text-center text-lg"
            disabled={submitting}
            aria-invalid={!!error}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="device-name">
            Device name <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input
            id="device-name"
            type="text"
            autoComplete="off"
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            placeholder="e.g. floor tablet 1"
            className="h-11"
            disabled={submitting}
          />
        </div>

        {error && <p className="text-meta text-destructive">{error}</p>}

        <Button type="submit" variant="outline" size="lg" className="w-full" disabled={submitting || !code.trim()}>
          {submitting ? (
            <>
              <Loader2 className="animate-spin" />
              Setting up…
            </>
          ) : (
            "Set up this device"
          )}
        </Button>
      </form>
    </AuthSplitLayout>
  );
}
