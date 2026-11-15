import React from 'react';
import { Wordmark } from '@/components/brand/Wordmark';

interface AuthSplitLayoutProps {
  /** Big line on the brand panel. */
  headline?: React.ReactNode;
  /** Muted line under the headline. */
  subline?: React.ReactNode;
  children: React.ReactNode;
}


/** Login / PIN / enrollment frame: open sky and one calm line on the left, the form on a floating white card. */
const AuthSplitLayout: React.FC<AuthSplitLayoutProps> = ({
  headline = 'Open the till, take orders, close the day.',
  subline = 'Sign in with the account your manager set up for you.',
  children,
}) => (
  <div className="grid min-h-screen md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
    {/* No panel fill: the page's own sky shows through. */}
    <aside className="relative hidden flex-col justify-between overflow-hidden p-10 text-foreground md:flex lg:p-16">
      <Wordmark tone="onLight" size="lg" className="relative" />
      <div className="relative max-w-sm">
        {/* A small light that breathes: slow in, slow out. */}
        <span aria-hidden="true" className="breath -ml-4 mb-8 grid h-14 w-14 place-items-center rounded-full">
          <span className="block h-2.5 w-2.5 rounded-full bg-primary/70" />
        </span>
        <p className="text-[34px] font-medium leading-[1.18] tracking-[-0.03em]">{headline}</p>
        <p className="mt-5 text-base leading-relaxed text-muted-foreground">{subline}</p>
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
        <div className="w-full max-w-[27rem] animate-rise rounded-[2rem] bg-card/85 px-6 py-8 shadow-soft backdrop-blur-sm motion-reduce:animate-none sm:px-9 sm:py-10">
          {children}
        </div>
      </div>
    </main>
  </div>
);

export default AuthSplitLayout;
