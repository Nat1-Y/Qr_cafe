import { tn } from '@/i18n';
import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  ClipboardList,
  Coffee,
  CreditCard,
  Store,
  Users,
  Utensils,
  Wrench,
  type IconType,
} from '@/components/icons';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import BranchBadge from '@/components/common/BranchBadge';
import { useAdminDashboardData } from './hooks/useAdminDashboardData';
import { levels } from './components/InventoryPanel';
import { formatETB } from '@/lib/format';
import { tones, type Tone } from '@/lib/tones';
import { cn } from '@/lib/utils';

/** The main places, as big colour cards. Everything else is in the side menu. */
const PLACES: Array<{ label: string; path: string; icon: IconType; tone: Tone }> = [
  { label: 'Orders', path: '/dashboard/orders', icon: ClipboardList, tone: tones.sky },
  { label: 'Payments', path: '/dashboard/payments', icon: CreditCard, tone: tones.mint },
  { label: 'Menu', path: '/dashboard/menu', icon: Utensils, tone: tones.peach },
  { label: 'Store', path: '/dashboard/store', icon: Store, tone: tones.sea },
  { label: 'Staff', path: '/dashboard/employees', icon: Users, tone: tones.lilac },
  { label: 'Reports', path: '/dashboard/reports', icon: BarChart3, tone: tones.sun },
  { label: 'Tables', path: '/dashboard/tables', icon: Coffee, tone: tones.rose },
  { label: 'Settings', path: '/dashboard/settings/data-management', icon: Wrench, tone: tones.sky },
];

function greeting(hour: number) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Owner home on the till: hello, three numbers for today, and the main places. */
const AdminDashboard = () => {
  const { user } = useAuth() as any;
  const navigate = useNavigate();
  const { loading, dashboardData } = useAdminDashboardData();

  const lowCount = useMemo(
    () => (Array.isArray(dashboardData.inventoryItems) ? dashboardData.inventoryItems : []).filter((i: any) => levels(i).isLow).length,
    [dashboardData.inventoryItems],
  );

  const name = String(user?.full_name || user?.username || '').trim().split(/\s+/)[0];
  const { stats } = dashboardData;

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-4 md:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[26px] font-medium leading-tight tracking-[-0.025em] text-foreground sm:text-title">
          {greeting(new Date().getHours())}
          {name ? `, ${name}` : ''}
        </h1>
        <BranchBadge />
      </header>

      {/* Three plain numbers for today */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-card" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Figure label="Money in today" value={formatETB(stats.todayRevenue)} />
          <Figure label="Orders today" value={String(stats.todayOrders)} />
          <Figure label="Not paid yet" value={formatETB(stats.unpaidTotal)} />
        </div>
      )}

      {/* Only when something needs the owner */}
      {!loading && lowCount > 0 && (
        <button
          type="button"
          onClick={() => navigate('/dashboard/store')}
          className="flex w-full items-center justify-between gap-3 rounded-card bg-[#fdf5d9] px-5 py-4 text-left text-[#9a6c00] transition-colors hover:bg-[#fbefc4]"
        >
          <span className="font-semibold">
            {tn(lowCount, '{n} item is running low', '{n} items are running low')}
          </span>
          <span className="text-sm font-semibold">Open Store</span>
        </button>
      )}

      <nav aria-label="Places" className="grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
        {PLACES.map((p) => (
          <button
            key={p.path}
            type="button"
            onClick={() => navigate(p.path)}
            className={cn(
              'flex aspect-[4/3] flex-col justify-between rounded-card p-5 text-left text-white shadow-soft outline-none',
              'transition-[transform,filter] duration-300 hover:brightness-110 motion-safe:hover:-translate-y-0.5',
              'focus-visible:ring-4 focus-visible:ring-ring',
              p.tone.bold,
            )}
          >
            <span className="grid size-12 place-items-center rounded-2xl bg-white/20">
              <p.icon className="size-6" />
            </span>
            <span className="text-lg font-semibold leading-tight">{p.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
};

const Figure: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-card bg-card px-5 py-4 shadow-soft">
    <p className="text-sm text-muted-foreground">{label}</p>
    <p className="mt-1 text-kpi leading-tight text-foreground">{value}</p>
  </div>
);

export default AdminDashboard;
