import Image from "next/image";

import { Wordmark } from "@/components/brand/wordmark";

/** Login / PIN / enrollment frame: soft blush brand panel left, light form right. */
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
  return (
    <div className="grid min-h-screen bg-background md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <aside className="relative hidden flex-col justify-between gap-8 overflow-hidden bg-secondary p-10 text-foreground md:flex">
        {/* A faint warm glow and a whisper of the logo: brand presence without a heavy block of colour. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(110%_75%_at_0%_0%,rgb(156_52_68/0.08),transparent_60%),radial-gradient(90%_70%_at_100%_100%,rgb(252_236_4/0.10),transparent_60%)]"
        />
        <Image
          src="/brand/logo.png"
          alt=""
          aria-hidden="true"
          width={1024}
          height={1024}
          className="pointer-events-none absolute -right-28 -bottom-28 size-[26rem] max-w-none opacity-[0.05] select-none"
        />

        <Wordmark tone="onLight" size="lg" className="relative" />
        {panel ? (
          <div className="relative">{panel}</div>
        ) : (
          <div className="relative max-w-sm">
            <span aria-hidden="true" className="mb-6 block h-1 w-10 rounded-full bg-wine/40" />
            <p className="text-[32px] leading-[1.2] font-semibold tracking-[-0.02em]">{headline}</p>
            <p className="mt-4 text-base text-muted-foreground">{subline}</p>
          </div>
        )}
        <p className="relative text-sm text-muted-foreground">
          <span lang="am" className="font-[family-name:var(--font-ethiopic)] font-semibold text-primary">
            እንኳን ደህና መጡ
          </span>
          <span className="mx-2 opacity-50">·</span>
          Welcome
        </p>
      </aside>

      <main className="flex min-h-screen flex-col px-4 py-8 md:px-12">
        <Wordmark tone="onLight" className="md:hidden" />
        <div className="flex flex-1 items-center justify-center py-8">
          <div className="w-full max-w-sm">{children}</div>
        </div>
      </main>
    </div>
  );
}
