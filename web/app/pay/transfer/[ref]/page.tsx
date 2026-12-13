"use client";

import { use, useEffect, useRef, useState } from "react";
import {
  ArrowLeftIcon,
  CameraIcon,
  CheckCircle2Icon,
  CheckIcon,
  CopyIcon,
  Loader2Icon,
  ShieldCheckIcon,
  XCircleIcon,
} from "@/components/icons";
import { BigButton } from "@/components/customer/bits";
import { GuestApiError, transferPayment, type TransferDetails, type TransferMethod } from "@/lib/customer/api";
import { ImagePrepError, RECEIPT_SHAPE, prepareImage } from "@/lib/image-prep";
import { readReceiptQr, type ReceiptQr } from "@/lib/receipt-qr";
import { cn } from "@/lib/utils";

const METHOD: Record<
  TransferMethod,
  { name: string; app: string; accountLabel: string; refLabel: string; refHint: string; placeholder: string }
> = {
  telebirr: {
    name: "telebirr",
    app: "telebirr app or *127#",
    accountLabel: "telebirr number",
    refLabel: "Transaction number",
    refHint: "It's on your telebirr receipt and in the confirmation SMS: 10 letters and numbers.",
    placeholder: "e.g. CHU8KX3A1B",
  },
  cbe: {
    name: "CBE",
    app: "Commercial Bank of Ethiopia: CBE Mobile",
    accountLabel: "CBE account",
    refLabel: "Reference or receipt link",
    refHint: "The reference on your CBE receipt starts with FT. You can also paste the receipt link.",
    placeholder: "e.g. FT26344ABCDE",
  },
  boa: {
    name: "Bank of Abyssinia",
    app: "BoA Mobile banking",
    accountLabel: "Bank of Abyssinia account",
    refLabel: "Reference",
    refHint: "The reference on your Bank of Abyssinia receipt starts with FT.",
    placeholder: "e.g. FT26344ABC12",
  },
};

const money = (n: number, currency: string) =>
  `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency === "ETB" ? "Birr" : currency}`;

function errorText(e: unknown, fallback: string): string {
  if (e instanceof GuestApiError) {
    if (e.isNetwork) return "No internet. Check your connection and try again.";
    if (e.message) return e.message;
  }
  return fallback;
}

/**
 * Paying a QR order by transfer to the café's own account: choose the bank
 * (or call a waiter when it isn't listed), send the money, attach the
 * receipt. The receipt's QR code gives the transaction number (typed only
 * when it can't be read); the server looks it up with the bank and only then
 * places the order (see backend transfer-checkout.service.ts).
 */
export default function TransferPaymentPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = use(params);
  const [details, setDetails] = useState<TransferDetails | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [method, setMethod] = useState<TransferMethod | null>(null);
  /** The guest has said which bank they pay with (the first screen). */
  const [picked, setPicked] = useState(false);
  /** "My bank isn't here": asking a waiter / asked. */
  const [help, setHelp] = useState<"idle" | "sending" | "sent">("idle");
  const [copied, setCopied] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [hasPhoto, setHasPhoto] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reference, setReference] = useState("");
  /** The receipt's QR code was read: no typing needed (unless the guest asks to). */
  const [fromQr, setFromQr] = useState<ReceiptQr | null>(null);
  const [typing, setTyping] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    transferPayment
      .details(ref)
      .then((d) => {
        setDetails(d);
        setMethod(d.methods[0]?.id ?? null);
        // Every guest starts at "How will you pay?", even one coming back with a
        // receipt attached; the receipt stays attached after they choose.
        setHasPhoto(d.has_photo);
        // Already paid (e.g. the guest came back here): straight back to the café.
        if (d.status === "succeeded" && d.return_url) window.location.replace(d.return_url);
      })
      .catch((e: unknown) =>
        setLoadError(e instanceof GuestApiError && e.status === 404 ? "This payment link isn't valid." : "Couldn't load this payment. Please try again."),
      );
  }, [ref]);

  useEffect(() => () => void (photoUrl && URL.revokeObjectURL(photoUrl)), [photoUrl]);

  const current = details?.methods.find((m) => m.id === method) ?? null;
  const info = method ? METHOD[method] : null;

  const copyAccount = async () => {
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current.account);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Copy isn't allowed here; the number is on screen to type.
    }
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setUploading(true);
    setFromQr(null);
    setTyping(false);
    let qr: ReceiptQr | null = null;
    try {
      // Read the QR code from the full-size picture while the small copy uploads.
      const [image, read] = await Promise.all([prepareImage(file, RECEIPT_SHAPE), readReceiptQr(file)]);
      await transferPayment.photo(ref, image);
      setPhotoUrl(URL.createObjectURL(image));
      setHasPhoto(true);
      if (read && details?.methods.some((m) => m.id === read.method)) {
        qr = read;
        setMethod(read.method);
        setReference(read.reference);
        setFromQr(read);
      } else if (read) {
        setError(`This is a ${METHOD[read.method].name} receipt, but ${details?.merchant ?? "the café"} doesn't take ${METHOD[read.method].name} transfers.`);
      }
    } catch (e) {
      setError(e instanceof ImagePrepError ? e.message : errorText(e, "Couldn't attach the photo. Please try again."));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
    // Everything we need is on the receipt: check it straight away.
    if (qr) await check(qr.method, qr.reference);
  };

  const check = async (m: TransferMethod | null = method, typed: string = reference) => {
    if (!m || !typed.trim()) return;
    setError(null);
    setChecking(true);
    try {
      const r = await transferPayment.verify(ref, m, typed.trim());
      if (r.status === "succeeded") {
        setPaid(true);
        const back = r.return_url ?? details?.return_url;
        if (back) setTimeout(() => window.location.replace(back), 1300);
      } else {
        setError("We couldn't confirm this payment yet. Please try again.");
      }
    } catch (e) {
      setError(errorText(e, "We couldn't check your payment. Please try again."));
    } finally {
      setChecking(false);
    }
  };

  /** The guest says which bank they pay with. */
  const choose = (m: TransferMethod) => {
    if (m !== method) {
      setMethod(m);
      // A receipt read for another bank doesn't apply any more.
      if (fromQr && fromQr.method !== m) {
        setFromQr(null);
        setReference("");
      }
    }
    setError(null);
    setPicked(true);
  };

  /** "My bank isn't here": a waiter comes over. */
  const askWaiter = async () => {
    setError(null);
    setHelp("sending");
    try {
      await transferPayment.help(ref);
      setHelp("sent");
    } catch (e) {
      // Already asked a moment ago: they're on their way.
      if (e instanceof GuestApiError && e.status === 429) setHelp("sent");
      else {
        setHelp("idle");
        setError(errorText(e, "Couldn't call a waiter. Please wave to a member of staff."));
      }
    }
  };

  const goBack = () => {
    if (details?.return_url) window.location.replace(details.return_url);
    else history.back();
  };

  return (
    <div className="min-h-dvh text-foreground [font-feature-settings:'tnum']">
      <main className="mx-auto max-w-md px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
        {loadError ? (
          <Panel className="p-6 text-center">
            <XCircleIcon className="mx-auto size-8 text-destructive" />
            <p className="mt-3 text-[15px]">{loadError}</p>
          </Panel>
        ) : !details ? (
          <div className="flex justify-center py-24">
            <Loader2Icon className="size-7 animate-spin text-primary" />
          </div>
        ) : paid ? (
          <Panel className="p-8 text-center" role="status">
            <CheckCircle2Icon className="mx-auto size-12 text-success" />
            <p className="mt-4 text-lg font-semibold">Payment confirmed</p>
            <p className="mt-1 text-sm text-muted-foreground">Your order is on its way. Taking you back to {details.merchant}…</p>
          </Panel>
        ) : !details.open ? (
          <Panel className="p-6 text-center">
            <XCircleIcon className="mx-auto size-8 text-destructive" />
            <p className="mt-3 text-[15px]">This payment has timed out. Go back and start your order again.</p>
            <BigButton variant="secondary" size="lg" className="mt-5" onClick={goBack}>
              Back to the menu
            </BigButton>
          </Panel>
        ) : (
          <>
            <button
              type="button"
              onClick={goBack}
              className="-ml-2 mb-3 inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-sm text-muted-foreground hover:text-foreground">
              <ArrowLeftIcon className="size-4" /> Back
            </button>

            <Panel className="p-5">
              <p className="text-sm text-muted-foreground">Pay {details.merchant}</p>
              <p className="mt-1 text-[2rem] leading-tight font-semibold tracking-tight">{money(details.amount, details.currency)}</p>
              <p className="mt-2 text-xs text-muted-foreground">Your order goes to the kitchen as soon as the payment is confirmed.</p>
            </Panel>

            {!picked ? (
              /* 0. Which bank: the café's accounts, or a waiter when theirs isn't here. */
              <Panel className="mt-4 p-5">
                <h2 className="text-[15px] font-semibold">How will you pay?</h2>
                <p className="mt-1 text-sm text-body">Choose the bank or wallet you&apos;ll send the money with.</p>
                <div className="mt-4 flex flex-col gap-2.5">
                  {details.methods.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => choose(m.id)}
                      className="flex min-h-16 items-center justify-between gap-3 rounded-2xl bg-secondary px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
                      <span>
                        <span className="block text-[15px] font-semibold">{METHOD[m.id].name}</span>
                        <span className="block text-xs text-muted-foreground">{METHOD[m.id].app}</span>
                      </span>
                      <ArrowLeftIcon className="size-4 shrink-0 rotate-180 text-muted-foreground" aria-hidden />
                    </button>
                  ))}
                </div>

                <div className="mt-5 border-t pt-4">
                  {help === "sent" ? (
                    <p role="status" className="rounded-2xl bg-success/10 px-4 py-3 text-sm text-success">
                      A waiter is on the way to your table to help you pay.
                    </p>
                  ) : (
                    <>
                      <p className="text-sm text-body">Your bank isn&apos;t here?</p>
                      <BigButton variant="secondary" size="lg" className="mt-2" disabled={help === "sending"} onClick={() => void askWaiter()}>
                        {help === "sending" ? <Loader2Icon className="animate-spin" /> : null}
                        Call a waiter for help
                      </BigButton>
                    </>
                  )}
                </div>
                {error && (
                  <p role="alert" className="mt-4 rounded-2xl bg-destructive-soft px-4 py-3 text-sm text-destructive">
                    {error}
                  </p>
                )}
              </Panel>
            ) : (
              <>
              {/* 1. Send the money */}
              <Panel className="mt-4 p-5">
                <div className="flex items-center justify-between gap-3">
                  <Step n={1} title="Send the money" />
                  <button
                    type="button"
                    onClick={() => {
                      setPicked(false);
                      setError(null);
                    }}
                    className="text-sm font-medium text-primary underline-offset-2 hover:underline">
                    Change bank
                  </button>
                </div>
                {current && info && (
                  <div className="mt-4 rounded-2xl bg-secondary px-4 py-3.5">
                    <p className="text-xs text-muted-foreground">{info.accountLabel}</p>
                    <div className="mt-0.5 flex items-center justify-between gap-3">
                      <span className="font-mono text-lg font-semibold tracking-wide break-all">{current.account}</span>
                      <button
                        type="button"
                        onClick={copyAccount}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-card px-3 py-1.5 text-xs font-medium shadow-soft hover:text-primary">
                        {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
                        {copied ? "Copied" : "Copy"}
                      </button>
                    </div>
                    {current.name && <p className="mt-1 text-sm text-body">{current.name}</p>}
                  </div>
                )}
                <p className="mt-3 text-sm text-body">
                  Send <strong className="font-semibold text-foreground">{money(details.amount, details.currency)}</strong>
                  {info ? ` with ${info.name}` : ""}. Keep the receipt.
                </p>
              </Panel>

              {/* 2. The receipt photo */}
              <Panel className="mt-4 p-5">
                <Step n={2} title="Attach your receipt" done={hasPhoto} />
                <p className="mt-2 text-sm text-body">A screenshot or a photo of the payment receipt.</p>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => void pickPhoto(e.target.files?.[0])}
                  aria-label="Receipt photo"
                />
                {photoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photoUrl} alt="Your receipt" className="mt-3 max-h-56 w-full rounded-xl bg-secondary object-contain" />
                )}
                {hasPhoto && !photoUrl && <p className="mt-3 text-sm text-success">Receipt attached.</p>}
                <BigButton variant="secondary" size="lg" className="mt-3" disabled={uploading} onClick={() => fileRef.current?.click()}>
                  {uploading ? <Loader2Icon className="animate-spin" /> : <CameraIcon />}
                  {uploading ? "Attaching…" : hasPhoto ? "Choose another photo" : "Choose photo"}
                </BigButton>
              </Panel>

              {/* 3. The transaction number: read from the receipt's QR code, typed only when it can't be. */}
              {hasPhoto && fromQr && !typing && (
                <Panel className="mt-4 p-5">
                  <Step n={3} title="Payment details" done />
                  <p className="mt-2 text-sm text-body">
                    We read the {METHOD[fromQr.method].name} receipt
                    {fromQr.method === "telebirr" && (
                      <>
                        {" "}
                        <span className="font-mono font-semibold text-foreground">{fromQr.reference}</span>
                      </>
                    )}{" "}
                    from your photo. Nothing to type.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setTyping(true);
                      setReference("");
                      setError(null);
                    }}
                    className="mt-2 text-sm font-medium text-primary underline-offset-2 hover:underline">
                    Type the number instead
                  </button>
                </Panel>
              )}
              {hasPhoto && (!fromQr || typing) && (
              <Panel className="mt-4 p-5">
                <Step n={3} title="Enter the transaction number" />
                {photoUrl && !fromQr && !typing && (
                  <p className="mt-2 text-sm text-body">We couldn&apos;t read the code on this receipt, so please type the number.</p>
                )}
                {info && (
                  <label className="mt-3 block">
                    <span className="mb-1.5 block text-sm font-medium">{info.refLabel}</span>
                    <input
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void check();
                      }}
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={info.placeholder}
                      className="h-12 w-full rounded-field bg-card px-4 font-mono text-[15px] uppercase shadow-soft outline-none placeholder:font-sans placeholder:normal-case placeholder:text-muted-foreground focus-visible:ring-4 focus-visible:ring-ring"
                    />
                    <span className="mt-1.5 block text-xs text-muted-foreground">{info.refHint}</span>
                  </label>
                )}
              </Panel>
              )}

              {error && (
                <p role="alert" className="mt-4 rounded-2xl bg-destructive-soft px-4 py-3 text-sm text-destructive">
                  {error}
                </p>
              )}

              <BigButton
                className="mt-5"
                disabled={checking || uploading || !hasPhoto || !reference.trim() || !method}
                onClick={() => void check()}>
                {checking ? <Loader2Icon className="animate-spin" /> : <ShieldCheckIcon />}
                {checking ? `Checking with ${info?.name ?? "the bank"}…` : error && fromQr && !typing ? "Check again" : "Confirm payment"}
              </BigButton>
              {!hasPhoto && <p className="mt-2 text-center text-xs text-muted-foreground">Attach your receipt first.</p>}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function Panel({ className, children, ...rest }: React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={cn("rounded-3xl bg-card shadow-soft", className)} {...rest}>
      {children}
    </section>
  );
}

function Step({ n, title, done }: { n: number; title: string; done?: boolean }) {
  return (
    <h2 className="flex items-center gap-2.5 text-[15px] font-semibold">
      <span
        className={cn(
          "flex size-6 items-center justify-center rounded-full text-xs",
          done ? "bg-success text-white" : "bg-primary/10 text-primary",
        )}>
        {done ? <CheckIcon className="size-3.5" /> : n}
      </span>
      {title}
    </h2>
  );
}
