"use client";

import { t } from "@/lib/i18n";
import { use, useEffect, useState } from "react";
import { CheckCircle2Icon, CreditCardIcon, FlaskConicalIcon, Loader2Icon, LockIcon, SmartphoneIcon, XCircleIcon } from "@/components/icons";
import { testGateway, GuestApiError } from "@/lib/customer/api";
import { cn } from "@/lib/utils";

type Details = Awaited<ReturnType<typeof testGateway.details>>;
type Method = "telebirr" | "cbebirr" | "mpesa" | "card";

const METHODS: Array<{ id: Method; name: string; hint: string; icon: typeof SmartphoneIcon }> = [
  { id: "telebirr", name: "telebirr", hint: "Approve on your phone", icon: SmartphoneIcon },
  { id: "cbebirr", name: "CBE Birr", hint: "Approve on your phone", icon: SmartphoneIcon },
  { id: "mpesa", name: "M-Pesa", hint: "Approve on your phone", icon: SmartphoneIcon },
  { id: "card", name: "Card", hint: "Visa or Mastercard", icon: CreditCardIcon },
];

const money = (n: number, currency: string) =>
  `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

/**
 * The mock payment gateway's hosted checkout (see backend mock.provider.ts).
 * It behaves like a real payment page — choose a method, approve, return to
 * the café — but no money moves: the outcome reaches the café through the
 * same kind of signed callback a real gateway sends.
 */
export default function TestPaymentCheckout({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = use(params);
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState<Method>("telebirr");
  const [phone, setPhone] = useState("0911 23 45 67");
  const [stage, setStage] = useState<"choose" | "approving" | "done" | "leaving">("choose");
  const [result, setResult] = useState<"success" | "failed" | "cancelled" | null>(null);

  useEffect(() => {
    testGateway
      .details(ref)
      .then((d) => {
        setDetails(d);
        // Already finished (e.g. the guest came back here): go straight back.
        if (d.status !== "pending" && d.status !== "created" && d.return_url) window.location.replace(d.return_url);
      })
      .catch((e: unknown) => setError(e instanceof GuestApiError && e.status === 404 ? "This payment link isn't valid." : "Couldn't load this payment. Please try again."));
  }, [ref]);

  const finish = async (outcome: "success" | "failed" | "cancelled") => {
    setResult(outcome);
    setStage(outcome === "cancelled" ? "leaving" : "approving");
    try {
      // Mobile money: the guest "approves on their phone" for a moment.
      if (outcome !== "cancelled") await new Promise((r) => setTimeout(r, 1600));
      const r = await testGateway.complete(ref, outcome);
      setStage("done");
      const back = r.return_url ?? details?.return_url;
      if (back) setTimeout(() => window.location.replace(back), outcome === "cancelled" ? 200 : 1300);
    } catch {
      setStage("choose");
      setResult(null);
      setError("Something went wrong. Please try again.");
    }
  };

  return (
    <div className="min-h-dvh bg-[#f1f3f9] text-[#111827] [font-feature-settings:'tnum']">
      <div className="flex items-center justify-center gap-2 bg-[#fef3c7] px-4 py-2 text-center text-xs font-medium text-[#92400e]">
        <FlaskConicalIcon className="size-3.5 shrink-0" />
        Test payment — mock gateway. No real money moves.
      </div>

      <main className="mx-auto max-w-md px-4 pt-6 pb-10">
        <div className="mb-5 flex items-center justify-between">
          <span className="text-lg font-semibold tracking-tight">Test payment gateway</span>
          <span className="flex items-center gap-1 text-xs text-[#4b5563]">
            <LockIcon className="size-3.5" /> Secure checkout
          </span>
        </div>

        {error ? (
          <div className="rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-black/5">
            <XCircleIcon className="mx-auto size-8 text-[#c0392b]" />
            <p className="mt-3 text-[15px]">{error}</p>
          </div>
        ) : !details ? (
          <div className="flex justify-center py-20">
            <Loader2Icon className="size-7 animate-spin text-[#4f46e5]" />
          </div>
        ) : stage === "done" || stage === "approving" ? (
          <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-black/5">
            {stage === "approving" ? (
              <>
                <Loader2Icon className="mx-auto size-10 animate-spin text-[#4f46e5]" />
                <p className="mt-4 text-lg font-semibold">
                  {method === "card" ? "Processing your card…" : `Approve the payment in ${METHODS.find((m) => m.id === method)?.name}`}
                </p>
                <p className="mt-1 text-sm text-[#4b5563]">{t("{amount} to {merchant}", { amount: money(details.amount, details.currency), merchant: details.merchant })}</p>
              </>
            ) : result === "success" ? (
              <>
                <CheckCircle2Icon className="mx-auto size-12 text-[#4f46e5]" />
                <p className="mt-4 text-lg font-semibold">Payment successful</p>
                <p className="mt-1 text-sm text-[#4b5563]">{t("Taking you back to {merchant}…", { merchant: details.merchant })}</p>
              </>
            ) : (
              <>
                <XCircleIcon className="mx-auto size-12 text-[#c0392b]" />
                <p className="mt-4 text-lg font-semibold">{result === "failed" ? "Payment failed" : "Payment cancelled"}</p>
                <p className="mt-1 text-sm text-[#4b5563]">{t("Taking you back to {merchant}…", { merchant: details.merchant })}</p>
              </>
            )}
          </div>
        ) : (
          <>
            <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5">
              <p className="text-sm text-[#4b5563]">{t("Pay {merchant}", { merchant: details.merchant })}</p>
              <p className="mt-1 text-[2rem] leading-tight font-semibold tracking-tight">{money(details.amount, details.currency)}</p>
              <p className="mt-2 text-xs text-[#6b7280]">{t("Reference {upperCase}", { upperCase: details.reference.slice(0, 8).toUpperCase() })}</p>
            </section>

            <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5" aria-label="Payment method">
              <p className="mb-3 text-sm font-medium">Pay with</p>
              <div className="grid grid-cols-2 gap-2.5">
                {METHODS.map((m) => {
                  const on = method === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setMethod(m.id)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-xl border px-3 py-3 text-left transition-colors focus-visible:ring-4 focus-visible:ring-[#4f46e5]/40 focus-visible:outline-none",
                        on ? "border-[#4f46e5] bg-[#eef2ff] ring-1 ring-[#4f46e5]" : "border-black/10 hover:bg-black/[0.02]",
                      )}>
                      <m.icon className={cn("size-5 shrink-0", on ? "text-[#4f46e5]" : "text-[#6b7280]")} />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{m.name}</span>
                        <span className="block truncate text-[11px] text-[#6b7280]">{m.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {method === "card" ? (
                <p className="mt-4 rounded-xl bg-[#f1f3f9] px-3.5 py-3 text-sm text-[#4b5563]">Test card •••• 4242 · 12/30</p>
              ) : (
                <label className="mt-4 block">
                  <span className="mb-1.5 block text-sm font-medium">Phone number</span>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    inputMode="tel"
                    className="h-11 w-full rounded-xl border border-black/10 bg-white px-3.5 text-[15px] outline-none focus:border-[#4f46e5] focus:ring-4 focus:ring-[#4f46e5]/25"
                  />
                </label>
              )}
            </section>

            <button
              type="button"
              onClick={() => void finish("success")}
              className="mt-5 flex h-[3.25rem] w-full items-center justify-center gap-2 rounded-2xl bg-[#4f46e5] text-[15px] font-semibold text-white shadow-sm transition-colors hover:bg-[#4338ca] focus-visible:ring-4 focus-visible:ring-[#4f46e5]/40 focus-visible:outline-none">
              <LockIcon className="size-4" /> Pay {money(details.amount, details.currency)}
            </button>
            <button
              type="button"
              onClick={() => void finish("cancelled")}
              className="mt-2 h-11 w-full rounded-2xl text-sm font-medium text-[#4b5563] hover:bg-black/[0.03]">
              Cancel and go back
            </button>
            <p className="mt-6 text-center text-xs text-[#6b7280]">
              Testing?{" "}
              <button type="button" onClick={() => void finish("failed")} className="underline underline-offset-2 hover:text-[#111827]">
                Simulate a failed payment
              </button>
            </p>
          </>
        )}
      </main>
    </div>
  );
}
