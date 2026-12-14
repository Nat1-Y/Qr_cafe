"use client";

import { HandHelpingIcon, Loader2Icon, ShieldCheckIcon } from "@/components/icons";
import { useI18n } from "@/lib/customer/i18n";
import { BigButton } from "./bits";

/**
 * Full-screen state around paying online: going to the payment page,
 * confirming on the way back, still waiting, or — rarely — paid but the
 * order couldn't be placed (staff will help).
 */
export function PaymentScreen({
  phase,
  intentId,
  checkoutUrl,
  onRetry,
  onDone,
}: {
  phase: "opening" | "confirming" | "waiting" | "help";
  intentId: string;
  /** Where to finish paying while the payment is still open. */
  checkoutUrl?: string | null;
  onRetry: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();

  if (phase === "help") {
    return (
      <main role="alert" className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-warning-soft text-warning">
          <HandHelpingIcon className="size-7" aria-hidden />
        </span>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{t("paidNeedsHelpTitle")}</h1>
        <p className="text-[0.9375rem] text-body">{t("paidNeedsHelp")}</p>
        <p className="rounded-xl bg-secondary px-4 py-2.5 text-xs text-muted-foreground">
          {t("paymentRef")}: <span className="font-mono text-foreground">{intentId.slice(0, 8).toUpperCase()}</span>
        </p>
        <BigButton variant="secondary" size="lg" onClick={onDone} className="mt-2">
          {t("backToMenu")}
        </BigButton>
      </main>
    );
  }

  const waiting = phase === "waiting";
  // Our own page (pay by transfer): nothing outside will confirm it; the guest has to finish there.
  const ownPage = Boolean(checkoutUrl?.startsWith("/"));
  return (
    <main aria-busy={!waiting} className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
      <span className="relative flex size-16 items-center justify-center rounded-full bg-highlight/60 text-primary">
        {waiting ? <ShieldCheckIcon className="size-7" aria-hidden /> : <Loader2Icon className="size-7 animate-spin" aria-hidden />}
      </span>
      <h1 role="status" className="text-xl font-semibold tracking-tight text-foreground">
        {phase === "opening" ? t("openingPayment") : waiting ? t(ownPage ? "notPaidYet" : "stillWaiting") : t("confirmingPayment")}
      </h1>
      {waiting ? (
        <div className="mt-2 flex w-full flex-col gap-2.5">
          {checkoutUrl && (
            <BigButton onClick={() => window.location.assign(checkoutUrl)}>{t("continuePaying")}</BigButton>
          )}
          <BigButton variant={checkoutUrl ? "secondary" : "primary"} onClick={onRetry}>
            {t("checkAgain")}
          </BigButton>
          <BigButton variant="secondary" size="lg" onClick={onDone}>
            {t("backToMenu")}
          </BigButton>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("confirmingHint")}</p>
      )}
      <p className="mt-6 flex items-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheckIcon className="size-3.5" aria-hidden />
        {t("securedOnline")}
      </p>
    </main>
  );
}
