"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Scanner, type IDetectedBarcode } from "@yudiel/react-qr-scanner";

import { LanguageSwitch } from "@/components/language-switch";
import Logo from "@/components/layout/logo";
import { PoweredByNyt } from "@/components/brand/nyt-promo";
import { PinDots, PinKeypad } from "@/components/pin-keypad";
import { Button } from "@/components/ui/button";
import { InstallApp } from "@/components/install-app";
import { Loader2, QrCodeIcon, XIcon } from "@/components/icons";
import { getToken } from "@/lib/api";
import { getUser, homeOf, personLogin, roleLabel } from "@/lib/auth";
import { applyWindowSession } from "@/lib/window-session";
import { ERROR_TEXT, friendlyError } from "@/lib/errors";
import { landingRoute } from "@/lib/permissions";
import { announceBrandChange } from "@/lib/tenant-brand";
import {
  choosePhonePerson,
  forgetPhonePerson,
  isPersonId,
  personAppPath,
  personCodeFrom,
  phonePeople,
  redeemPersonCode,
  setWindowPerson,
  windowPerson,
  type PhonePerson,
} from "@/lib/person";
import { cn } from "@/lib/utils";

const PIN_LENGTH = 4;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => Array.from(w)[0]?.toUpperCase())
    .join("") || "?";

/**
 * A person's own phone. Their sign-in QR code (from the Staff page) opens this
 * page with a one-time code after the #: that sets the phone up and says whose
 * it is. From then on the page asks only for their 4-number PIN.
 */
export function PinSignIn() {
  const router = useRouter();
  // undefined = still looking, null = this phone isn't anyone's yet.
  const [person, setPerson] = useState<PhonePerson | null | undefined>(undefined);
  const [problem, setProblem] = useState("");
  const [scanning, setScanning] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // The code works once: never send the same one twice.
  const sentCode = useRef<string | null>(null);

  // A tablet shared by several people, opened without saying whose app it is.
  const [choices, setChoices] = useState<PhonePerson[]>([]);

  /**
   * Opens this person's PIN keypad, or their own page if their app is still
   * signed in. Someone else signed in in their own app icon on this tablet
   * stays signed in there: each icon keeps its own person.
   */
  const openPerson = useCallback(
    (id: string): PhonePerson | null => {
      const chosen = choosePhonePerson(id);
      setChoices([]);
      setPerson(chosen);
      if (!chosen) return null;
      setWindowPerson(chosen.id);
      applyWindowSession();
      // This window reads only this person's sign-in (lib/window-session.ts).
      const user = getToken() ? getUser() : null;
      // Still signed in: straight to their own page.
      if (user?.id === chosen.id) router.replace(homeOf(user, landingRoute));
      return chosen;
    },
    [router],
  );

  const redeem = useCallback(
    async (code: string) => {
      if (sentCode.current === code) return;
      sentCode.current = code;
      setScanning(false);
      setProblem("");
      setPin("");
      setError("");
      setPerson(undefined);
      const id = code.split(".")[0];
      let done: PhonePerson | null = null;
      try {
        done = await redeemPersonCode(code);
        announceBrandChange();
      } catch (err) {
        // Scanned again on a tablet that already has them: just ask the PIN.
        done = phonePeople().find((p) => p.id === id) ?? null;
        if (!done) {
          setPerson(null);
          setProblem(friendlyError(err));
        }
        // No internet: the same code may be tried again.
        if (!done && !(err as { status?: number })?.status) {
          sentCode.current = null;
          return;
        }
      }
      if (done) {
        // Reload on this person's own address (used code taken out), so
        // "Install app" makes an icon that is only theirs.
        setWindowPerson(done.id);
        window.location.replace(personAppPath(done));
        return;
      }
      window.history.replaceState(window.history.state, "", window.location.pathname);
    },
    [],
  );

  useEffect(() => {
    const open = () => {
      const code = personCodeFrom(window.location.hash);
      if (code) {
        void redeem(code);
        return;
      }
      // Whose app this is: the icon's own address, else this window, else the
      // only person set up here. Several and none chosen: show their names.
      const asked = new URLSearchParams(window.location.search).get("p");
      const id = (isPersonId(asked) ? asked : null) ?? windowPerson();
      if (id) {
        if (!openPerson(id)) {
          setWindowPerson(null);
          setProblem("This tablet is not set up for you yet. Scan your QR code.");
        }
        return;
      }
      const people = phonePeople();
      if (people.length === 1) openPerson(people[0].id);
      else if (people.length > 1) {
        setPerson(null);
        setChoices(people);
      } else setPerson(null);
    };
    // Reads this phone's storage and the address, which only exist in the browser.
    open();
    const onHash = () => {
      if (personCodeFrom(window.location.hash)) open();
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [redeem, openPerson]);

  const submit = useCallback(
    async (entered: string) => {
      if (!person || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        const user = await personLogin(person.id, entered);
        router.replace(homeOf(user, landingRoute));
      } catch (err) {
        const message = err instanceof Error ? err.message : "";
        if (/set up this device/i.test(message)) {
          // The owner removed this phone from the Devices page.
          forgetPhonePerson(person.id);
          setWindowPerson(null);
          setPerson(null);
          setProblem("This phone was removed. Ask your manager for a new QR code.");
        } else {
          const text = friendlyError(err);
          setError(text === friendlyError({ message: ERROR_TEXT.wrongLogin }) ? "Wrong PIN. Try again." : text);
        }
        setPin("");
        busyRef.current = false;
        setBusy(false);
      }
    },
    [person, router],
  );

  const press = useCallback(
    (digit: string) => {
      if (busyRef.current || pin.length >= PIN_LENGTH) return;
      const next = pin + digit;
      setError("");
      setPin(next);
      // Sign in the moment the last number is typed.
      if (next.length === PIN_LENGTH) void submit(next);
    },
    [pin, submit],
  );

  const backspace = useCallback(() => {
    if (busyRef.current) return;
    setError("");
    setPin((p) => p.slice(0, -1));
  }, []);

  useEffect(() => {
    if (!person) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") backspace();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [person, press, backspace]);

  function onScan(results: IDetectedBarcode[]) {
    const raw = results?.[0]?.rawValue;
    if (!raw) return;
    // A waiter's own QR, scanned here: it belongs to the waiter app.
    if (/\/waiter\/enroll#/.test(raw) && personCodeFrom(raw)) {
      window.location.replace(`/waiter/enroll#${personCodeFrom(raw)}`);
      return;
    }
    const code = personCodeFrom(raw);
    if (code) {
      void redeem(code);
      return;
    }
    setScanning(false);
    setProblem("That is not a sign-in QR code. Ask your manager to open yours on the Staff page.");
  }

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 pt-5 pb-4 sm:pt-14">
      <LanguageSwitch className="fixed top-4 right-4 z-40" />
      <span className="breath shrink-0 rounded-full">
        <Logo className={person ? "size-16 sm:size-28" : "size-24 sm:size-28"} />
      </span>

      <main className="flex w-full max-w-sm flex-1 flex-col items-center pt-3 sm:pt-8">
        {person === undefined ? (
          <Loader2 className="mt-16 size-7 animate-spin text-muted-foreground" aria-label="Loading…" />
        ) : person ? (
          <div className="flex w-full animate-rise flex-col items-center motion-reduce:animate-none">
            <span
              aria-hidden
              data-no-translate
              className="flex size-14 items-center justify-center rounded-full bg-highlight text-lg font-semibold text-highlight-foreground">
              {initials(person.name)}
            </span>
            <h1 data-no-translate className="mt-2 max-w-full truncate text-xl font-medium text-foreground">
              {person.name}
            </h1>
            <p className="text-sm text-muted-foreground">{roleLabel(person.role)}</p>

            <div className="mt-3 flex h-8 items-center sm:mt-6">
              {busy ? (
                <Loader2 className="size-5 animate-spin text-primary" />
              ) : (
                <PinDots length={PIN_LENGTH} filled={pin.length} error={!!error} />
              )}
            </div>
            <p
              role={error ? "alert" : undefined}
              className={cn("min-h-5 text-center text-sm", error ? "text-destructive" : "text-muted-foreground")}>
              {error || "Type your 4-number PIN"}
            </p>
            <div className="mt-3 sm:mt-6">
              <PinKeypad onDigit={press} onBackspace={backspace} disabled={busy} />
            </div>
            {/* Each person installs their own icon, so a shared tablet has one per person. */}
            <InstallApp className="mt-4" />
            <button
              type="button"
              onClick={() => {
                setWindowPerson(null);
                setPin("");
                setError("");
                setPerson(null);
                setChoices(phonePeople().filter((p) => p.id !== person.id));
              }}
              className="mt-3 rounded-full px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground">
              Not you?
            </button>
          </div>
        ) : choices.length && !scanning ? (
          <div className="w-full animate-rise text-center motion-reduce:animate-none">
            <h1 className="text-title text-foreground">Who are you?</h1>
            <ul className="mt-6 space-y-3">
              {choices.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => openPerson(p.id)}
                    className="flex w-full items-center gap-3 rounded-card bg-card px-4 py-3 text-left shadow-sm transition-colors hover:bg-accent">
                    <span
                      aria-hidden
                      data-no-translate
                      className="flex size-11 shrink-0 items-center justify-center rounded-full bg-highlight font-semibold text-highlight-foreground">
                      {initials(p.name)}
                    </span>
                    <span className="min-w-0">
                      <span data-no-translate className="block truncate text-base font-medium text-foreground">
                        {p.name}
                      </span>
                      <span className="block text-sm text-muted-foreground">{roleLabel(p.role)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="outline"
              className="mt-5 w-full"
              onClick={() => {
                setProblem("");
                setScanning(true);
              }}>
              <QrCodeIcon />
              Someone new? Scan QR code
            </Button>
          </div>
        ) : (
          <div className="w-full animate-rise text-center motion-reduce:animate-none">
            <h1 className="text-title text-foreground">Scan your QR code</h1>
            <p className="mt-2 text-base text-muted-foreground">
              Your manager can show it to you: Staff, your name, then “Sign-in QR”.
            </p>
            {problem ? (
              <p role="alert" className="mt-5 text-base text-destructive">
                {problem}
              </p>
            ) : null}
            <div className="mt-7 space-y-3">
              {scanning ? (
                <>
                  <div className="overflow-hidden rounded-card bg-ink">
                    <Scanner
                      onScan={onScan}
                      onError={() => {
                        setScanning(false);
                        setProblem("Can't open the camera here. Use your phone's own camera to scan the QR code.");
                      }}
                      formats={["qr_code"]}
                      components={{ finder: true }}
                      styles={{ container: { width: "100%" } }}
                    />
                  </div>
                  <Button type="button" variant="outline" className="w-full" onClick={() => setScanning(false)}>
                    <XIcon />
                    Cancel scan
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  onClick={() => {
                    setProblem("");
                    setScanning(true);
                  }}>
                  <QrCodeIcon />
                  Scan QR code
                </Button>
              )}
            </div>
          </div>
        )}
        {person !== undefined ? (
          <Link
            href="/branch"
            className="mt-5 rounded-full px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground">
            Sign in with a username
          </Link>
        ) : null}
      </main>

      <PoweredByNyt placement="business-sign-in" className="mt-6 text-[11px] opacity-70" />
    </div>
  );
}
