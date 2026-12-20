"use client";

import { LanguageSwitch } from "@/components/language-switch";
import { Wordmark } from "@/components/brand/wordmark";
import { useTenantBrand } from "@/components/brand/tenant-brand";
import { PLATFORM, nytLink } from "@/lib/brand";
import { PoweredByNyt } from "@/components/brand/nyt-promo";

/**
 * Sign-in / PIN / device set-up frame: open sky on the left with the brand
 * and one calm line, the form on the right on a white card that floats. Wears the business's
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
    <div className="grid min-h-screen md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {/* No panel fill: the page's own sky shows through. */}
      <aside className="relative hidden flex-col justify-between gap-8 overflow-hidden p-10 text-foreground md:flex lg:p-16">
        <Wordmark size="lg" className="relative" />
        {panel ? (
          <div className="relative">{panel}</div>
        ) : (
          <div className="relative max-w-sm">
            {/* A small light that breathes: slow in, slow out. */}
            <span aria-hidden="true" className="breath mb-8 -ml-4 grid size-14 place-items-center rounded-full">
              <span className="block size-2.5 rounded-full bg-primary/70" />
            </span>
            <p className="text-[34px] leading-[1.18] font-medium tracking-[-0.03em]">{headline}</p>
            <p className="mt-5 text-base leading-relaxed text-muted-foreground">{subline}</p>
          </div>
        )}
        {tenant ? (
          <PoweredByNyt placement="business-sign-in" className="relative w-fit" />
        ) : (
          <p data-no-translate className="relative flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span lang="am" className="font-[family-name:var(--font-ethiopic)] font-semibold text-primary">
              እንኳን ደህና መጡ
            </span>
            <span className="opacity-50">·</span>
            Welcome
            <span className="opacity-50">·</span>
            <a href={nytLink("sign-in")} target="_blank" rel="noopener" className="font-medium hover:text-foreground hover:underline">
              {PLATFORM.websiteLabel}
            </a>
          </p>
        )}
      </aside>

      <main className="flex min-h-screen min-w-0 flex-col px-5 py-8 md:px-12">
        <div className="flex items-center gap-3">
          <Wordmark className="md:hidden" />
          <LanguageSwitch className="ml-auto" />
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[27rem] animate-rise rounded-[2rem] bg-card/85 px-6 py-8 shadow-soft backdrop-blur-sm motion-reduce:animate-none sm:px-9 sm:py-10">
            {children}
          </div>
        </div>
        {tenant ? (
          <PoweredByNyt placement="business-sign-in" className="mx-auto text-[11px] md:hidden" />
        ) : (
          <a
            href={nytLink("sign-in")}
            target="_blank"
            rel="noopener"
            className="mx-auto text-[11px] text-muted-foreground hover:text-foreground md:hidden">
            {PLATFORM.company} · {PLATFORM.websiteLabel}
          </a>
        )}
      </main>
    </div>
  );
}
