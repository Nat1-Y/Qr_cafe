import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Printer, RefreshCw, Settings2, Users, type IconType } from '@/components/icons';
import { cn } from '@/lib/utils';
import type { Tone } from '@/lib/tones';
import { tones } from '@/lib/tones';

export interface MoneyTileData {
  label: string;
  value: React.ReactNode;
  hint: string;
  icon: IconType;
  tone: Tone;
}

/** Bold solid card for one number, in the owner dashboard's style. */
export const MoneyTile: React.FC<MoneyTileData> = ({ label, value, hint, icon: Icon, tone }) => (
  <div className={cn('flex min-h-[164px] min-w-0 flex-col justify-between rounded-card p-6 text-white shadow-soft', tone.bold)}>
    <div className="flex items-start justify-between gap-3">
      <span className="grid size-11 place-items-center rounded-2xl bg-white/20">
        <Icon className="size-6" />
      </span>
      <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-eyebrow">{hint}</span>
    </div>
    <div className="mt-4 min-w-0">
      <p className="break-words text-kpi leading-tight">{value}</p>
      <p className="mt-0.5 truncate text-sm font-semibold text-white/90">{label}</p>
    </div>
  </div>
);

interface QuickAction {
  label: string;
  hint: string;
  icon: IconType;
  tone: Tone;
  onClick: () => void;
  disabled?: boolean;
  spinning?: boolean;
}

const ActionTile: React.FC<QuickAction> = ({ label, hint, icon: Icon, tone, onClick, disabled, spinning }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={cn(
      'group flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors',
      'hover:bg-row-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50',
    )}
  >
    <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl', tone.tile, tone.ink)}>
      <Icon className={cn('size-5', spinning && 'animate-spin')} />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-semibold text-foreground">{label}</span>
      <span className="block truncate text-meta text-muted-foreground">{hint}</span>
    </span>
    <ChevronRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
  </button>
);

interface QuickActionsProps {
  syncStatus: any;
  onManualSync: () => void;
  onTestPrint: () => void;
}

/** Card of everyday shortcuts: waiters, printers, test print, send now. */
export const QuickActions: React.FC<QuickActionsProps> = ({ syncStatus, onManualSync, onTestPrint }) => {
  const navigate = useNavigate();
  const actions: QuickAction[] = [
    {
      label: 'Waiters',
      hint: 'See and add waiters',
      icon: Users,
      tone: tones.lilac,
      onClick: () => navigate('/dashboard/cashier/employees'),
    },
    {
      label: 'Printers',
      hint: 'Printer settings',
      icon: Settings2,
      tone: tones.sea,
      onClick: () => navigate('/dashboard/cashier/printer-settings'),
    },
    {
      label: 'Test print',
      hint: 'Print a test page',
      icon: Printer,
      tone: tones.sun,
      onClick: onTestPrint,
    },
  ];
  if (syncStatus.online) {
    actions.push({
      label: syncStatus.syncing ? 'Sending…' : 'Send now',
      hint:
        syncStatus.unsyncedCount > 0
          ? `${syncStatus.unsyncedCount} waiting to send`
          : 'Everything is sent',
      icon: RefreshCw,
      tone: tones.sky,
      onClick: onManualSync,
      disabled: syncStatus.syncing,
      spinning: syncStatus.syncing,
    });
  }

  return (
    <nav aria-label="Shortcuts" className="rounded-card bg-card p-3 shadow-soft">
      <p className="px-3 pb-1 pt-2 text-eyebrow text-muted-foreground">Shortcuts</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1">
        {actions.map((a) => (
          <ActionTile key={a.label} {...a} />
        ))}
      </div>
    </nav>
  );
};
