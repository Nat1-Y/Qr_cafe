"use client";

import { PlatformMark, Wordmark } from "@/components/brand/wordmark";
import { useTenantBrand } from "@/components/brand/tenant-brand";
import { PLATFORM } from "@/lib/brand";

/**
 * Sign-in / PIN / device set-up frame: a quiet panel on the left with the
 * brand, the form on the right with plenty of room. Wears the business's
 * look on a device set up for one of its branches, the platform's otherwise.
 */
export function AuthSplitLayout({
  headline = "Open the till, take orders, close the day.",
  subline = "Sign in with the account your manager set up for you.",
  panel,
  children,
}: {
  headline?: React.ReactNode;
  subline?: React.ReactNode;
  /** Replaces the headline on the brand panel with something useful. */
  panel?: React.ReactNode;
  children: React.ReactNode;
}) {
  const tenant = useTenantBrand();
  return (
    <div className="grid min-h-screen bg-background md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <aside className="relative hidden flex-col justify-between gap-8 overflow-hidden bg-brand-soft/60 p-10 text-foreground md:flex lg:p-14">
        {/* Two faint glows of the brand colour: presence without a heavy block of colour. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(110%_75%_at_0%_0%,color-mix(in_oklab,var(--primary)_9%,transparent),transparent_62%),radial-gradient(90%_70%_at_100%_100%,color-mix(in_oklab,var(--accent)_10%,transparent),transparent_60%)]"
        />
        {tenant?.logoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element -- decorative watermark
          <img
            src={tenant.logoSrc}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -bottom-24 size-[24rem] max-w-none object-contain opacity-[0.05] select-none"
          />
        ) : !tenant ? (
          <PlatformMark className="pointer-events-none absolute -right-10 bottom-16 h-auto w-[22rem] max-w-none opacity-[0.045]" />
        ) : null}

        <Wordmark size="lg" className="relative" />
        {panel ? (
          <div className="relative">{panel}</div>
        ) : (
          <div className="relative max-w-sm">
            <span aria-hidden="true" className="mb-6 block h-1 w-10 rounded-full bg-accent/40" />
            <p className="text-[32px] leading-[1.2] font-semibold tracking-[-0.02em]">{headline}</p>
            <p className="mt-4 text-base text-muted-foreground">{subline}</p>
          </div>
        )}
        <p className="relative flex items-center gap-2 text-xs text-muted-foreground">
          {tenant ? (
            <>
              Powered by <PlatformMark className="h-3 opacity-80" /> <span className="sr-only">NYT</span>
              {PLATFORM.company}
            </>
          ) : (
            <>
              <span lang="am" className="font-[family-name:var(--font-ethiopic)] font-semibold text-primary">
                እንኳን ደህና መጡ
              </span>
              <span className="opacity-50">·</span>
              Welcome
            </>
          )}
        </p>
      </aside>

      <main className="flex min-h-screen flex-col px-5 py-8 md:px-12">
        <Wordmark className="md:hidden" />
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm">{children}</div>
        </div>
        {tenant ? (
          <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground md:hidden">
            Powered by <PlatformMark className="h-2.5 opacity-80" /> {PLATFORM.company}
          </p>
        ) : null}
      </main>
    </div>
  );
}
