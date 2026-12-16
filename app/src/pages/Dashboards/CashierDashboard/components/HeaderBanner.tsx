import { t } from "@/i18n";
import React from 'react';
import { Eye, EyeOff, RefreshCw } from '@/components/icons';
import { cn } from '@/lib/utils';

interface HeaderBannerProps {
  /** First name shown in the greeting. */
  userName?: string;
  /** The sections this cashier works for (none = all). */
  sections: string[];
  qzStatus: any;
  syncStatus: any;
  onManualSync: () => void;
  /** True while a sync the cashier asked for is running. */
  manualSyncing: boolean;
  /** Money still to take, already formatted (or hidden). */
  toPay: string;
  /** Money taken today, already formatted (or hidden). */
  moneyIn: string;
  showNumbers: boolean;
  onToggleNumbers: () => void;
}

/** A small coloured note that only shows when something needs attention. */
const Alert: React.FC<{ children: React.ReactNode; bad?: boolean }> = ({ children, bad }) => (
  <span
    className={cn(
      'inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold',
      bad ? 'bg-[#fdeaea] text-[#c62828]' : 'bg-[#fdf5d9] text-[#9a6c00]',
    )}
  >
    {children}
  </span>
);

/** Top of the till: hello, two numbers, and a note only if something is wrong. */
export const HeaderBanner: React.FC<HeaderBannerProps> = ({
  userName,
  sections,
  qzStatus,
  syncStatus,
  onManualSync,
  manualSyncing,
  toPay,
  moneyIn,
  showNumbers,
  onToggleNumbers,
}) => {
  const name = (userName || '').trim().split(/\s+/)[0];
  const notSent = Number(syncStatus.unsyncedCount) || 0;

  return (
    <header className="space-y-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <h1 className="text-[26px] font-medium leading-tight tracking-[-0.025em] text-foreground sm:text-title">{t("Hello{value}", { value: name ? `, ${name}` : '' })}</h1>
          {sections.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {sections.map((s) => (
                <span key={s} className="rounded-full bg-highlight px-2.5 py-0.5 text-eyebrow text-highlight-foreground">
                  {s}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Figure label="To pay" value={toPay} />
          <Figure label="Money in today" value={moneyIn} />
          <button
            type="button"
            onClick={onManualSync}
            disabled={manualSyncing}
            title="Send your work and get the latest orders, staff and menu"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-card px-4 text-sm font-semibold text-primary shadow-soft transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-60"
          >
            <RefreshCw className={cn('size-5', manualSyncing && 'animate-spin')} />
            {manualSyncing ? 'Syncing…' : 'Sync'}
          </button>
          <button
            type="button"
            onClick={onToggleNumbers}
            className="grid size-10 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
            aria-label={showNumbers ? 'Hide numbers' : 'Show numbers'}
            title={showNumbers ? 'Hide numbers' : 'Show numbers'}
          >
            {showNumbers ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
          </button>
        </div>
      </div>

      {(!syncStatus.online || !qzStatus.connected || notSent > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {!syncStatus.online && <Alert bad>No internet. Keep working, it sends later.</Alert>}
          {!qzStatus.connected && <Alert>Printer not connected</Alert>}
          {notSent > 0 && syncStatus.online && (
            <button type="button" onClick={onManualSync} disabled={manualSyncing}>
              <Alert>
                <RefreshCw className={cn('size-4', manualSyncing && 'animate-spin')} />
                {manualSyncing ? 'Sending…' : t("{n} not sent yet · Send now", { n: notSent })}
              </Alert>
            </button>
          )}
        </div>
      )}
    </header>
  );
};

const Figure: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-2xl bg-card px-4 py-2 shadow-soft">
    <p className="text-meta text-muted-foreground">{label}</p>
    <p className="text-lg font-semibold leading-tight text-foreground">{value}</p>
  </div>
);
