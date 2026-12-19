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
import { readReceipt, type ReadReceipt } from "@/lib/read-receipt";
import { type ReceiptQr } from "@/lib/receipt-qr";
import { receiptNumberMissing } from "@/lib/receipt-text";
import { cn } from "@/lib/utils";

const METHOD: Record<
  TransferMethod,
  { name: string; accountLabel: string; refLabel: string; refHint: string; placeholder: string }
> = {
  telebirr: {
    name: "telebirr",
    accountLabel: "telebirr number",
    refLabel: "Transaction number",
    refHint: "It's on your telebirr receipt and in the confirmation SMS: 10 letters and numbers.",
    placeholder: "e.g. CHU8KX3A1B",
  },
  cbe: {
    name: "CBE",
    accountLabel: "CBE account",
    refLabel: "Reference or receipt link",
    refHint: "The reference on your CBE receipt starts with FT. You can also paste the receipt link.",
    placeholder: "e.g. FT26344ABCDE",
  },
  boa: {
    name: "Bank of Abyssinia",
    accountLabel: "Bank of Abyssinia account",
    refLabel: "Reference",
    refHint: "The reference on your Bank of Abyssinia receipt starts with FT.",
    placeholder: "e.g. FT26344ABC12",
  },
  awash: {
    name: "Awash Bank",
    accountLabel: "Awash Bank account",
    refLabel: "Receipt link",
    refHint: "Paste the receipt link from Awash Bank's SMS. It starts with awashpay.awashbank.com.",
    placeholder: "awashpay.awashbank.com:8225/…",
  },
  dashen: {
    name: "Dashen Bank",
    accountLabel: "Dashen Bank account",
    refLabel: "Transaction Reference",
    refHint: "It's on your Dashen receipt, like 173WDTS2631301Yz. Type it exactly, small and capital letters as shown, or paste the receipt link.",
    placeholder: "e.g. 173WDTS2631301Yz",
  },
};

/** Whose receipts the café takes (older servers: just its accounts' banks). */
const receiptsOf = (d: TransferDetails | null): TransferMethod[] => d?.receipts ?? d?.methods.map((m) => m.id) ?? [];

/** Pasted links keep their letters as they are; references are shown in capitals. */
const isLink = (m: TransferMethod | null) => m === "cbe" || m === "awash" || m === "dashen";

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
 * Paying a QR order by transfer to the café's own account. The guest sees
 * every account the café takes, sends the money, then attaches the receipt:
 * it must be a telebirr, CBE or Bank of Abyssinia receipt showing the money
 * arriving in the café's account at that bank. The receipt's QR code says which bank it is and gives the
 * transaction number from the QR code or the printed words; only when neither
 * can be read does the guest say which app they paid with and type the number.
 * The server looks it up with that bank
 * and only then places the order (see backend transfer-checkout.service.ts).
 * Anyone who can't pay this way calls a waiter.
 */
export default function TransferPaymentPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = use(params);
  const [details, setDetails] = useState<TransferDetails | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Which bank's receipt this is: from its QR code, or the guest says when typing. */
  const [method, setMethod] = useState<TransferMethod | null>(null);
  /** "Call a waiter for help": asking a waiter / asked. */
  const [help, setHelp] = useState<"idle" | "sending" | "sent">("idle");
  /** The account just copied. */
  const [copied, setCopied] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [hasPhoto, setHasPhoto] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reference, setReference] = useState("");
  /** The receipt's QR code or printed number was read: no typing needed (unless the guest asks to). */
  const [fromQr, setFromQr] = useState<ReceiptQr | null>(null);
  const [ocrTries, setOcrTries] = useState<string[]>([]);
  /** The QR code said which bank, but not the number (Dashen's): the guest types it. */
  const [qrBankOnly, setQrBankOnly] = useState<TransferMethod | null>(null);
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
        // One bank only: that's the receipt's bank. Otherwise the QR code (or the guest) says.
        setMethod(receiptsOf(d).length === 1 ? receiptsOf(d)[0] : null);
        setHasPhoto(d.has_photo);
        // Already paid (e.g. the guest came back here): straight back to the café.
        if (d.status === "succeeded" && d.return_url) window.location.replace(d.return_url);
      })
      .catch((e: unknown) =>
        setLoadError(e instanceof GuestApiError && e.status === 404 ? "This payment link isn't valid." : "Couldn't load this payment. Please try again."),
      );
  }, [ref]);

  useEffect(() => () => void (photoUrl && URL.revokeObjectURL(photoUrl)), [photoUrl]);

  const info = method ? METHOD[method] : null;

  const copyAccount = async (m: { id: TransferMethod; account: string }) => {
    try {
      await navigator.clipboard.writeText(m.account);
      setCopied(m.account);
      setTimeout(() => setCopied((c) => (c === m.account ? null : c)), 1600);
    } catch {
      // Copy isn't allowed here; the number is on screen to type.
    }
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setUploading(true);
    setFromQr(null);
    setOcrTries([]);
    setQrBankOnly(null);
    setTyping(false);
    let qr: ReadReceipt | null = null;
    try {
      // Read the QR code or printed number from the full-size picture while the small copy uploads.
      const [image, read] = await Promise.all([prepareImage(file, RECEIPT_SHAPE), readReceipt(file)]);
      await transferPayment.photo(ref, image);
      setPhotoUrl(URL.createObjectURL(image));
      setHasPhoto(true);
      if (read && !read.reference && receiptsOf(details).includes(read.method)) {
        setMethod(read.method);
        setReference("");
        setQrBankOnly(read.method);
      } else if (read && receiptsOf(details).includes(read.method)) {
        qr = read;
        setMethod(read.method);
        setReference(read.candidates[0] ?? read.reference);
        setOcrTries(read.from === "ocr" ? read.candidates : []);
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
    if (qr) await check(qr.method, qr.candidates[0] ?? qr.reference, qr.from === "ocr" ? qr.candidates : []);
  };

  const check = async (m: TransferMethod | null = method, typed: string = reference, tries: string[] = ocrTries) => {
    if (!m || !typed.trim()) return;
    setError(null);
    setChecking(true);
    const refs = tries.length ? tries : [typed.trim()];
    try {
      let lastError: unknown = null;
      for (const reference of refs) {
        try {
          const r = await transferPayment.verify(ref, m, reference);
          if (r.status === "succeeded") {
            setPaid(true);
            const back = r.return_url ?? details?.return_url;
            if (back) setTimeout(() => window.location.replace(back), 1300);
            return;
          }
          setError("We couldn't confirm this payment yet. Please try again.");
          return;
        } catch (e) {
          lastError = e;
          const message = e instanceof GuestApiError ? e.message : "";
          if (!receiptNumberMissing(message)) throw e;
        }
      }
      throw lastError;
    } catch (e) {
      setError(errorText(e, "We couldn't check your payment. Please try again."));
    } finally {
      setChecking(false);
    }
  };

  /** Typing the number: the guest says which app they paid with. */
  const choose = (m: TransferMethod) => {
    if (m !== method) {
      setMethod(m);
      setReference("");
    }
    setError(null);
  };

  /** Can't pay with the café's accounts, or paid the wrong way: a waiter comes over. */
  const askWaiter = async () => {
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

            {/* 1. Send the money: every account the café takes. */}
            <Panel className="mt-4 p-5">
              <Step n={1} title="Send the money" />
              <p className="mt-2 text-sm text-body">
                Send <strong className="font-semibold text-foreground">{money(details.amount, details.currency)}</strong>{" "}
                {details.methods.length > 1 ? "to one of these accounts:" : "to this account:"}
              </p>
              <div className="mt-3 flex flex-col gap-2.5">
                {details.methods.map((m) => (
                  <div key={`${m.id}-${m.account}`} className="rounded-2xl bg-secondary px-4 py-3.5">
                    <p className="text-xs text-muted-foreground">
                      {METHOD[m.id].accountLabel}
                    </p>
                    <div className="mt-0.5 flex items-center justify-between gap-3">
                      <span className="font-mono text-lg font-semibold tracking-wide break-all">{m.account}</span>
                      <button
                        type="button"
                        onClick={() => void copyAccount(m)}
                        aria-label={`Copy the ${METHOD[m.id].accountLabel}`}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-card px-3 py-1.5 text-xs font-medium shadow-soft hover:text-primary">
                        {copied === m.account ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
                        {copied === m.account ? "Copied" : "Copy"}
                      </button>
                    </div>
                    {m.name && <p className="mt-1 text-sm text-body">{m.name}</p>}
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Keep the receipt: it must be a telebirr, CBE or Bank of Abyssinia receipt.
              </p>
              <div className="mt-4 border-t pt-4">
                <WaiterHelp help={help} onAsk={() => void askWaiter()} prompt="Can't pay with these?" />
              </div>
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

            {/* 3. The transaction number: read from the receipt, typed only when it can't be. */}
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
                  <p className="mt-2 text-sm text-body">
                    {qrBankOnly
                      ? `This is a ${METHOD[qrBankOnly].name} receipt. Its code doesn't include the number, so please type it.`
                      : "We couldn't read this receipt, so please type the number."}
                  </p>
                )}
                {receiptsOf(details).length > 1 && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-sm font-medium">Which app did you pay with?</p>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Which app did you pay with?">
                      {receiptsOf(details).map((id) => (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={method === id}
                          onClick={() => choose(id)}
                          className={cn(
                            "rounded-full px-4 py-2 text-sm font-medium transition-colors focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none",
                            method === id ? "bg-primary text-primary-foreground" : "bg-secondary hover:bg-muted",
                          )}>
                          {METHOD[id].name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {info && (
                  <label className="mt-4 block">
                    <span className="mb-1.5 block text-sm font-medium">{info.refLabel}</span>
                    <input
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void check();
                      }}
                      autoCapitalize={isLink(method) ? "none" : "characters"}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={info.placeholder}
                      className={cn(
                        "h-12 w-full rounded-field bg-card px-4 font-mono text-[15px] shadow-soft",
                        !isLink(method) && "uppercase",
                        "outline-none placeholder:font-sans placeholder:normal-case placeholder:text-muted-foreground focus-visible:ring-4 focus-visible:ring-ring",
                      )}
                    />
                    <span className="mt-1.5 block text-xs text-muted-foreground">{info.refHint}</span>
                  </label>
                )}
              </Panel>
            )}

            {error && (
              <div role="alert" className="mt-4 rounded-2xl bg-destructive-soft px-4 py-3 text-sm text-destructive">
                <p>{error}</p>
                {help === "sent" ? (
                  <p role="status" className="mt-2 font-medium">
                    A waiter is on the way to your table to help you pay.
                  </p>
                ) : (
                  <button
                    type="button"
                    disabled={help === "sending"}
                    onClick={() => void askWaiter()}
                    className="mt-2 font-medium underline underline-offset-2">
                    Call a waiter for help
                  </button>
                )}
              </div>
            )}

            <BigButton
              className="mt-5"
              disabled={checking || uploading || !hasPhoto || !reference.trim() || !method}
              onClick={() => void check()}>
              {checking ? <Loader2Icon className="animate-spin" /> : <ShieldCheckIcon />}
              {checking ? `Checking with ${info?.name ?? "the bank"}…` : error && fromQr && !typing ? "Check again" : "Confirm payment"}
            </BigButton>
            {!hasPhoto && <p className="mt-2 text-center text-xs text-muted-foreground">Attach your receipt first.</p>}
            {hasPhoto && !method && !fromQr && (
              <p className="mt-2 text-center text-xs text-muted-foreground">Choose which app you paid with.</p>
            )}
          </>
        )}
      </main>
    </div>
  );
}

/** "Call a waiter for help", or the answer once asked. */
function WaiterHelp({ help, onAsk, prompt }: { help: "idle" | "sending" | "sent"; onAsk: () => void; prompt: string }) {
  if (help === "sent") {
    return (
      <p role="status" className="rounded-2xl bg-success/10 px-4 py-3 text-sm text-success">
        A waiter is on the way to your table to help you pay.
      </p>
    );
  }
  return (
    <>
      <p className="text-sm text-body">{prompt}</p>
      <BigButton variant="secondary" size="lg" className="mt-2" disabled={help === "sending"} onClick={onAsk}>
        {help === "sending" ? <Loader2Icon className="animate-spin" /> : null}
        Call a waiter for help
      </BigButton>
    </>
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
