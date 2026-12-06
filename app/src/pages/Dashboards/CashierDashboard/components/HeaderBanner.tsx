import React from 'react';
import { cn } from '@/lib/utils';

interface HeaderBannerProps {
  /** First name shown in the greeting. */
  userName?: string;
  qzStatus: any;
  syncStatus: any;
  /** Orders currently waiting for payment, for the context line. */
  waitingCount?: number;
  /** Right side, e.g. the Today / Yesterday switch. */
  actions?: React.ReactNode;
}

const todayLabel = () =>
  new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

function greeting(hour: number) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/** A white pill with a coloured dot, e.g. "● Printer ready". */
const StatusPill: React.FC<{ tone: 'ok' | 'warn' | 'bad'; children: React.ReactNode }> = ({ tone, children }) => (
  <span className="inline-flex items-center gap-2 rounded-full bg-card px-3.5 py-1.5 text-meta font-medium text-foreground shadow-soft">
    <span
      className={cn(
        'h-2 w-2 rounded-full',
        tone === 'ok' ? 'bg-success' : tone === 'warn' ? 'bg-warning' : 'bg-destructive',
      )}
    />
    {children}
  </span>
);

/** Top of the till: greeting, today's date and how the till is doing. */
export const HeaderBanner: React.FC<HeaderBannerProps> = ({
  userName,
  qzStatus,
  syncStatus,
  waitingCount,
  actions,
}) => {
  const name = (userName || '').trim().split(/\s+/)[0];
  const context = [
    todayLabel(),
    waitingCount != null ? `${waitingCount} waiting for payment` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0 space-y-4">
        <div>
          <p className="eyebrow mb-1">Till</p>
          <h1 className="text-[26px] font-medium leading-tight tracking-[-0.025em] text-foreground sm:text-title">
            {greeting(new Date().getHours())}
            {name ? `, ${name}` : ''}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{context}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone={syncStatus.online ? 'ok' : 'bad'}>{syncStatus.online ? 'Online' : 'Offline'}</StatusPill>
          <StatusPill tone={qzStatus.connected ? 'ok' : 'warn'}>
            {qzStatus.connected ? 'Printer ready' : 'Printer not connected'}
          </StatusPill>
          <StatusPill tone="ok">Prints by itself</StatusPill>
          {syncStatus.unsyncedCount > 0 && (
            <StatusPill tone="warn">{syncStatus.unsyncedCount} not sent yet</StatusPill>
          )}
        </div>
      </div>

      {actions && <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">{actions}</div>}
    </header>
  );
};
