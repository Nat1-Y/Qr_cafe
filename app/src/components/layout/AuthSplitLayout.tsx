import React from 'react';
import { BrandLogo, Wordmark } from '@/components/brand/Wordmark';

interface AuthSplitLayoutProps {
  /** Big line on the brand panel. */
  headline?: React.ReactNode;
  /** Muted line under the headline. */
  subline?: React.ReactNode;
  children: React.ReactNode;
}


/** Login / PIN / enrollment frame: soft blush brand panel left, light form right. */
const AuthSplitLayout: React.FC<AuthSplitLayoutProps> = ({
  headline = 'Open the till, take orders, close the day.',
  subline = 'Sign in with the account your manager set up for you.',
  children,
}) => (
  <div className="grid min-h-screen bg-background md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
    <aside className="relative hidden flex-col justify-between overflow-hidden bg-highlight p-10 text-foreground md:flex">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_70%_at_0%_0%,rgb(255_255_255/0.7),transparent_60%)]"
      />
      <BrandLogo className="pointer-events-none absolute -bottom-28 -right-28 h-[26rem] w-[26rem] max-w-none opacity-[0.035] shadow-none" />
      <Wordmark tone="onLight" size="lg" className="relative" />
      <div className="relative max-w-sm">
        <span aria-hidden="true" className="mb-6 block h-1 w-12 rounded-full bg-primary/25" />
        <p className="text-[34px] font-semibold leading-[1.15] tracking-[-0.02em]">{headline}</p>
        <p className="mt-4 text-base text-muted-foreground">{subline}</p>
      </div>
      <p className="relative text-sm text-muted-foreground">
        <span lang="am" className="font-semibold text-primary">እንኳን ደህና መጡ</span>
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

export default AuthSplitLayout;
