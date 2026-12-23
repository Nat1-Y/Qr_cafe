"use client";
import { t } from "@/lib/i18n";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/i18n/toast";
import { EyeIcon, EyeOffIcon, MonitorSmartphoneIcon, QrCodeIcon, XIcon } from "@/components/icons";
import { Scanner, type IDetectedBarcode } from "@yudiel/react-qr-scanner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { homeOf, operatorLogin } from "@/lib/auth";
import { landingRoute } from "@/lib/permissions";
import { AuthSplitLayout } from "@/components/auth-split-layout";
import {
  clearDeviceEnrollment,
  enrollDevice,
  getDeviceEnrollment,
  type DeviceEnrollment,
} from "@/lib/device";
import { friendlyError } from "@/lib/errors";
import { getPhonePerson, personCodeFrom, type PhonePerson } from "@/lib/person";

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
 * Staff sign-in for managers, food & drinks managers and finance: set this
 * device up for a branch once, then sign in. On /branch it works for any
 * business; on a business's own page (/<slug>/branch) it wears that
 * business's look and only accepts its setup codes and its staff.
 */
export function BranchSignIn({ business }: { business?: { businessId: string; slug: string; name: string } }) {
  const router = useRouter();

  // Device enrollment must happen before anyone can sign in here — the device
  // token pins this browser to a branch so the backend can resolve the operator.
  const [enrollment, setEnrollment] = useState<DeviceEnrollment | null>(null);
  // Set when this phone was set up with a person's own QR code.
  const [person, setPerson] = useState<PhonePerson | null>(null);
  const [code, setCode] = useState("");
  const [deviceName, setDeviceName] = useState("");
  const [enrolling, setEnrolling] = useState(false);
  const [scanning, setScanning] = useState(false);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setEnrollment(getDeviceEnrollment());
    setPerson(getPhonePerson());
  }, []);

  async function enroll(rawCode: string) {
    const trimmed = rawCode.trim();
    if (!trimmed || enrolling) return;
    setEnrolling(true);
    try {
      const result = await enrollDevice(trimmed, deviceName, business?.slug);
      setEnrollment(result);
      setCode("");
      setDeviceName("");
      toast.success("Device set up. You can sign in now.");
    } catch (err: any) {
      toast.error(friendlyError(err, "That code didn't work. Check it and try again."));
    } finally {
      setEnrolling(false);
    }
  }

  function onEnroll(e: React.FormEvent) {
    e.preventDefault();
    enroll(code);
  }

  // A successful scan fills the code and immediately redeems it — point the
  // camera at the QR shown in the admin dashboard's Devices page.
  function onScan(results: IDetectedBarcode[]) {
    const raw = results?.[0]?.rawValue;
    if (!raw) return;
    // A person's own sign-in QR code: its page sets the phone up and asks the PIN.
    const personCode = personCodeFrom(raw);
    if (personCode) {
      window.location.assign(`/branch/pin#${personCode}`);
      return;
    }
    const scanned = extractCode(raw).toUpperCase();
    setScanning(false);
    setCode(scanned);
    enroll(scanned);
  }

  function onChangeDevice() {
    clearDeviceEnrollment();
    setEnrollment(null);
    setPerson(null);
    toast.success("Device removed. Enter a new setup code.");
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      // A PIN never has spaces; phone keyboards can add one after it.
      const secret = /^\s*\d{4}\s*$/.test(password) ? password.trim() : password;
      const user = await operatorLogin(username.trim(), secret, business?.slug);
      toast.success("Signed in");
      router.push(homeOf(user, landingRoute));
    } catch (err: any) {
      toast.error(friendlyError(err, "Couldn't sign in. Please try again."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthSplitLayout
      headline={business ? <>{t("{name}, from the back office.", { name: business.name })}</> : "Your branch, from the back office."}
      subline="Set this device up once, then sign in to look after orders, menu, staff and reports.">
      {enrollment && business && enrollment.businessId !== business.businessId ? (
        // Set up earlier for a different business: say so plainly.
        <div className="space-y-6">
          <div>
            <p className="eyebrow mb-1">This device</p>
            <h1 className="text-title text-foreground">Set up for another business</h1>
            <p className="mt-2 text-sm text-muted-foreground">{t("This device was set up for a different business. To use it for {name}, set it up again with {name}'s setup code.", { name: business.name })}</p>
          </div>
          <Button type="button" size="lg" className="w-full" onClick={onChangeDevice}>
            <MonitorSmartphoneIcon />
            Set it up for {business.name}
          </Button>
        </div>
      ) : enrollment ? (
        <>
          <div className="mb-8">
            <h1 className="text-title text-foreground">Sign in</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Managers, food &amp; drinks managers and finance sign in here.
            </p>
          </div>

          {person ? (
            <Button asChild variant="outline" size="lg" className="mb-6 w-full">
              <Link href="/branch/pin">Sign in with your PIN</Link>
            </Button>
          ) : null}

          <form onSubmit={onSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. hana"
                autoComplete="username"
                // Phones write a capital first letter or "fix" names by themselves.
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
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
              {loading ? "Signing in…" : "Sign in"}
            </Button>
          </form>

          <div className="mt-6 flex items-center justify-between gap-3 border-t border-border pt-4 text-sm">
            <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
              <MonitorSmartphoneIcon className="size-4 shrink-0 text-accent" />
              <span className="truncate">
                This device
                {enrollment.deviceName ? (
                  <span className="text-foreground"> · {enrollment.deviceName}</span>
                ) : null}
              </span>
            </span>
            <button
              type="button"
              onClick={onChangeDevice}
              className="shrink-0 rounded-full px-2 py-1 text-meta text-muted-foreground transition-colors hover:text-destructive">
              Change device
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="mb-8">
            <p className="eyebrow mb-1">First-time setup</p>
            <h1 className="text-title text-foreground">Set up this device</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Scan the QR code from your owner or manager, or type the setup code.
            </p>
          </div>

          {scanning ? (
            <div className="mb-5 space-y-3">
              <div className="overflow-hidden rounded-card bg-ink">
                <Scanner
                  onScan={onScan}
                  onError={() =>
                    toast.error(
                      "Can't open the camera. Allow the camera, or type the code.",
                    )
                  }
                  formats={["qr_code"]}
                  components={{ finder: true }}
                  styles={{ container: { width: "100%" } }}
                />
              </div>
              <Button type="button" variant="outline" className="w-full" onClick={() => setScanning(false)}>
                <XIcon />
                Cancel scan
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              size="lg"
              className="mb-5 w-full"
              disabled={enrolling}
              onClick={() => setScanning(true)}>
              <QrCodeIcon />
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

          <form onSubmit={onEnroll} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="enroll-code">Setup code</Label>
              <Input
                id="enroll-code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="A1B2C3D4E5F6"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                className="h-12 text-center text-lg font-semibold tracking-[0.2em]"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="enroll-name">
                Device name <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="enroll-name"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Example: Manager laptop"
                autoComplete="off"
                className="h-11"
              />
            </div>
            <Button type="submit" variant="outline" size="lg" className="w-full" disabled={enrolling || !code.trim()}>
              {enrolling ? "Setting up…" : "Set up this device"}
            </Button>
          </form>
        </>
      )}

      <p className="mt-6 text-sm text-muted-foreground">
        Owner?{" "}
        <Link href={business ? `/${business.slug}` : "/login"} className="font-semibold text-primary underline-offset-4 hover:underline">
          Owner sign-in
        </Link>
      </p>
    </AuthSplitLayout>
  );
}
