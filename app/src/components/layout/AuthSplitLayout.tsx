import React from 'react';
import { BrandLogo, Wordmark } from '@/components/brand/Wordmark';

interface AuthSplitLayoutProps {
  /** Big line on the terracotta panel. */
  headline?: React.ReactNode;
  /** Muted line under the headline. */
  subline?: React.ReactNode;
  children: React.ReactNode;
}


/** Login / PIN / enrollment frame: terracotta brand panel left, cream form right. */
const AuthSplitLayout: React.FC<AuthSplitLayoutProps> = ({
  headline = 'Open the till, take orders, close the day.',
  subline = 'Sign in with the account your manager set up for you.',
  children,
}) => (
  <div className="grid min-h-screen bg-background md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
    <aside className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground md:flex">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(110%_75%_at_0%_0%,rgb(156_52_68/0.55),transparent_60%),radial-gradient(90%_70%_at_100%_100%,rgb(0_0_0/0.32),transparent_60%)]"
      />
      <BrandLogo className="pointer-events-none absolute -bottom-28 -right-28 h-[26rem] w-[26rem] max-w-none opacity-[0.07] shadow-none" />
      <Wordmark size="lg" className="relative" />
      <div className="relative max-w-sm">
        <span aria-hidden="true" className="mb-6 block h-1 w-12 rounded-full bg-gold" />
        <p className="text-[34px] font-semibold leading-[1.15] tracking-[-0.02em]">{headline}</p>
        <p className="mt-4 text-base text-sidebar-muted">{subline}</p>
      </div>
      <p className="relative text-sm text-sidebar-muted">
        <span lang="am" className="font-semibold text-gold">እንኳን ደህና መጡ</span>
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
