import { LanguageSwitch } from '@/components/LanguageSwitch';
import React from 'react';
import { BrandLogo } from '@/components/brand/Wordmark';

interface AuthSplitLayoutProps {
  children: React.ReactNode;
}

/** Login / enrollment frame: only a big logo and the form card, centred on the sky. */
const AuthSplitLayout: React.FC<AuthSplitLayoutProps> = ({ children }) => (
  <main className="relative flex min-h-screen flex-col items-center justify-center gap-8 px-4 py-10">
    <LanguageSwitch className="absolute right-4 top-4" />
    <BrandLogo className="h-32 w-32 text-4xl sm:h-36 sm:w-36" />
    <div className="w-full max-w-[27rem] animate-rise rounded-[2rem] bg-card/85 px-6 py-8 shadow-soft backdrop-blur-sm motion-reduce:animate-none sm:px-9 sm:py-10">
      {children}
    </div>
  </main>
);

export default AuthSplitLayout;
