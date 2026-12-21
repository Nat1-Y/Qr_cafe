import { nextLangLabel, switchToOtherLang } from '@/components/LanguageSwitch';
import React, { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useNavigate, useLocation } from 'react-router-dom';
import api from '@/application';
import { ArrowLeft, Menu, X, ChevronLeft, ChevronRight, LayoutDashboard, Users, ShoppingBag, ClipboardList, CreditCard, BarChart3, LogOut, User, Coffee, DollarSign, Receipt, UserCog, Utensils, Wrench, Printer, RefreshCw, QrCode, Store, Globe } from "@/components/icons";
import { Wordmark } from '@/components/brand/Wordmark';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { replaceDepartmentConfigMap } from '@/infrastructure/printing/printer-config';
import { CashierPrintingProvider } from '@/context/CashierPrintingContext';
import { isStorePath } from '@/components/store/store-theme';

interface DashboardLayoutProps {
  children: React.ReactNode;
}

interface NavItem {
  name: string;
  href: string;
  icon: React.ElementType;
  roles: string[];
  group: string;
}

const ALL_NAV_ITEMS: NavItem[] = [
  { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, roles: ['admin', 'cashier'], group: 'Main' },
  { name: 'Profile', href: '/dashboard/profile', icon: User, roles: ['admin'], group: 'Main' },
  { name: 'Orders', href: '/dashboard/orders', icon: ClipboardList, roles: ['admin', 'cashier'], group: 'Daily work' },
  { name: 'Menu', href: '/dashboard/menu', icon: Utensils, roles: ['admin'], group: 'Daily work' },
  { name: 'Tables', href: '/dashboard/tables', icon: Coffee, roles: ['admin'], group: 'Daily work' },
  // One link: the Store home holds Inventory, Store locations and the tools.
  { name: 'Store', href: '/dashboard/store', icon: Store, roles: ['admin'], group: 'Daily work' },
  { name: 'Payments', href: '/dashboard/payments', icon: CreditCard, roles: ['admin', 'cashier'], group: 'Money' },
  { name: 'Expenses', href: '/dashboard/expenses', icon: DollarSign, roles: ['admin'], group: 'Money' },
  { name: 'Items sold', href: '/dashboard/payments-items', icon: Receipt, roles: ['admin'], group: 'Money' },
  { name: 'Staff', href: '/dashboard/employees', icon: Users, roles: ['admin'], group: 'Staff' },
  { name: 'Staff accounts', href: '/dashboard/users', icon: UserCog, roles: ['admin'], group: 'Staff' },
  { name: 'Reports', href: '/dashboard/reports', icon: BarChart3, roles: ['admin'], group: 'Reports' },
  { name: 'Payment types', href: '/dashboard/settings/payment-methods', icon: CreditCard, roles: ['admin'], group: 'Settings' },
  { name: 'Roles', href: '/dashboard/settings/roles', icon: UserCog, roles: ['admin'], group: 'Settings' },
  { name: 'Waiters', href: '/dashboard/cashier/employees', icon: Users, roles: ['cashier'], group: 'Daily work' },
  { name: 'Customer orders', href: '/dashboard/cashier/customer-orders', icon: QrCode, roles: ['cashier'], group: 'Daily work' },
  { name: 'New order', href: '/dashboard/cashier/select-waiter', icon: ShoppingBag, roles: ['cashier'], group: 'Daily work' },
  { name: 'Items sold today', href: '/dashboard/cashier/items-sold', icon: Receipt, roles: ['cashier'], group: 'Daily work' },
  {name: 'Settings', href: '/dashboard/settings/data-management', icon: Wrench, roles: ['admin'], group: 'Settings' },
  { name: 'Printer settings', href: '/dashboard/settings/printer-settings', icon: Printer, roles: ['admin'], group: 'Settings' },
  // Same page for cashiers. The owner's printer password (if set) still guards it.
  { name: 'Printer settings', href: '/dashboard/cashier/printer-settings', icon: Printer, roles: ['cashier'], group: 'Settings' },
  { name: 'App updates', href: '/dashboard/settings/updates', icon: RefreshCw, roles: ['admin', 'cashier'], group: 'Settings' },

];

const BRANCH_NAME = import.meta.env.VITE_BRANCH_NAME || '';

function getUserInitials(name: string) {
  return name.split(' ').map(n => n.charAt(0)).join('').toUpperCase().slice(0, 2);
}

const DashboardLayout: React.FC<DashboardLayoutProps> = ({ children }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const { user, logout, getRoleDisplayName } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [enableCashierReceipt, setEnableCashierReceipt] = useState(false);

  // Mirror the branch printer routing into this device's local config so the
  // auto-print queue honors it even on a station that never opened Printer
  // Settings (e.g. a fresh install). Only overwrites when the backend actually
  // has a saved map, so a locally-configured-but-not-yet-synced device is safe.
  useEffect(() => {
    if (!user?.role) return;
    let active = true;
    const fetchRouting = () =>
      api.settings
        .getPrinterRoutingSettings()
        .then((map: Record<string, unknown>) => {
          if (active && map && typeof map === 'object' && Object.keys(map).length > 0) {
            replaceDepartmentConfigMap(map);
          }
        })
        .catch(() => {});
    void fetchRouting();
    // Also brings the order-tablet sections up to date (they print no ticket).
    const again = window.setInterval(() => void fetchRouting(), 5 * 60_000);
    return () => {
      active = false;
      window.clearInterval(again);
    };
  }, [user?.role]);

  useEffect(() => {
    let active = true;
    if (user?.role !== 'cashier') {
      setEnableCashierReceipt(false);
      return;
    }
    api.settings
      .getReceiptSettings()
      .then((res: any) => {
        if (active) setEnableCashierReceipt(Boolean(res?.enable_cashier_receipt));
      })
      .catch(() => {
        if (active) setEnableCashierReceipt(false);
      });
    return () => {
      active = false;
    };
  }, [user?.role]);

  const filteredItems = ALL_NAV_ITEMS.filter(
    item => user?.role && item.roles.includes(user.role)
  );

  // Cashiers don't see company orders in the till app (removed 2026-12-06).
  if (user?.role === 'cafe_waiter') {
    filteredItems.push({
      name: 'Company orders',
      href: '/dashboard/organizations/orders',
      icon: ClipboardList,
      roles: [user.role],
      group: 'Operations',
    });
  }

  if (enableCashierReceipt && user?.role === 'cashier') {
    filteredItems.push({
      name: 'See receipt',
      href: '/dashboard/cashier/receipt',
      icon: Receipt,
      roles: ['cashier'],
      group: 'Operations',
    });
  }

  const groups = Array.from(new Set(filteredItems.map(i => i.group)));

  const isActive = (href: string) => {
    if (href === '/dashboard') return location.pathname === '/dashboard';
    if (href === '/dashboard/store') return isStorePath(location.pathname);
    return location.pathname === href || location.pathname.startsWith(href + '/');
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const userDisplayName = user?.full_name || user?.name || 'User';

  // Desktop sidebar: icon rail between md and lg, full width from lg unless
  // the user collapsed it. The mobile drawer always shows labels.
  const NavContent = ({ mobile = false }: { mobile?: boolean }) => {
    const labelInline = mobile ? '' : collapsed ? 'hidden' : 'hidden lg:inline';
    const labelBlock = mobile ? '' : collapsed ? 'hidden' : 'hidden lg:block';
    const rowAlign = mobile ? '' : collapsed ? 'justify-center' : 'justify-center lg:justify-start';
    const roleLine = [getRoleDisplayName(), BRANCH_NAME].filter(Boolean).join(' · ');

    return (
      <div className={cn('flex h-full flex-col text-sidebar-foreground', mobile && 'bg-sidebar shadow-pop')}>
        {/* Wordmark */}
        <div className={cn('flex h-16 shrink-0 items-center gap-2.5 px-4', rowAlign)}>
          <Wordmark tone="onLight" textClassName={labelBlock} />
          {mobile && (
            <button
              onClick={() => setSidebarOpen(false)}
              className="ml-auto flex h-9 w-9 items-center justify-center rounded-full text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Navigation */}
        <ScrollArea className="flex-1">
          <nav className="px-3 pb-4 pt-1">
            {groups.map((group, gi) => {
              const groupItems = filteredItems.filter(i => i.group === group);
              return (
                <div key={group} className={cn(gi > 0 && 'mt-5')}>
                  <p className={cn('mb-1.5 px-3 text-eyebrow text-sidebar-muted', labelBlock)}>{group}</p>
                  <ul className="space-y-0.5">
                    {groupItems.map(item => {
                      const Icon = item.icon;
                      const active = isActive(item.href);
                      return (
                        <li key={item.href}>
                          <button
                            title={item.name}
                            aria-current={active ? 'page' : undefined}
                            onClick={() => {
                              navigate(item.href);
                              setSidebarOpen(false);
                            }}
                            className={cn(
                              'flex h-10 w-full items-center gap-3 rounded-full px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                              rowAlign,
                              active
                                ? 'bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-soft [&>svg]:text-sidebar-primary'
                                : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground [&>svg]:text-sidebar-primary/60'
                            )}
                          >
                            <Icon className="h-[18px] w-[18px] shrink-0" />
                            <span className={cn('truncate', labelInline)}>{item.name}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </nav>
        </ScrollArea>

        {/* User */}
        <div className="shrink-0 p-3">
          <div className={cn('flex items-center gap-1', !mobile && (collapsed ? 'flex-col' : 'flex-col lg:flex-row'))}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className={cn(
                    'flex min-w-0 flex-1 items-center gap-2.5 rounded-full p-1.5 text-left transition-colors hover:bg-sidebar-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                    rowAlign
                  )}
                  title={userDisplayName}
                >
                  <Avatar className="h-8 w-8 shrink-0">
                    <AvatarFallback className="text-xs">{getUserInitials(userDisplayName)}</AvatarFallback>
                  </Avatar>
                  <div className={cn('min-w-0 flex-1', labelBlock)}>
                    <p className="truncate text-sm font-semibold">{userDisplayName}</p>
                    <p className="truncate text-meta text-sidebar-muted">{roleLine}</p>
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-56">
                <DropdownMenuLabel>
                  <p className="font-semibold">{userDisplayName}</p>
                  <p className="text-meta font-normal text-muted-foreground">{roleLine}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {user?.role === 'admin' && (
                  <>
                    <DropdownMenuItem onClick={() => navigate('/dashboard/profile')}>
                      <User className="h-4 w-4" />Profile
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem onClick={switchToOtherLang} data-no-translate>
                  <Globe className="h-4 w-4" />{nextLangLabel()}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
                  <LogOut className="h-4 w-4" />Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {!mobile && (
            <button
              onClick={() => setCollapsed(c => !c)}
              className={cn(
                'mt-1 hidden h-8 w-full items-center gap-2 rounded-full px-3 text-meta text-sidebar-muted transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground lg:flex',
                collapsed && 'justify-center px-0'
              )}
              aria-label={collapsed ? 'Open side menu' : 'Close side menu'}
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
              {!collapsed && <span>Close</span>}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <CashierPrintingProvider>
    <div className="flex h-screen overflow-hidden">
      {/* Desktop / tablet sidebar */}
      <aside className={cn(
        'hidden h-full shrink-0 transition-[width] duration-200 ease-out md:flex md:w-16 md:flex-col',
        collapsed ? 'lg:w-16' : 'lg:w-52'
      )}>
        <NavContent />
      </aside>

      {/* Mobile drawer */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-overlay backdrop-blur-[6px] md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside className={cn(
        'fixed inset-y-0 left-0 z-50 w-72 transition-transform duration-200 ease-out md:hidden',
        sidebarOpen ? 'translate-x-0' : '-translate-x-full'
      )}>
        <NavContent mobile />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Slim mobile bar — on larger screens the sidebar carries everything */}
        <header className="glass flex h-14 shrink-0 items-center gap-3 px-4 md:hidden">
          <button
            onClick={() => setSidebarOpen(true)}
            className="-ml-1.5 flex h-10 w-10 items-center justify-center rounded-full text-foreground hover:bg-muted"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Wordmark tone="onLight" />
        </header>

        <main className="flex-1 overflow-y-auto">
          {/* "Back" to the owner home cards on every other page (same as the web). */}
          {user?.role === 'admin' && location.pathname !== '/dashboard' && (
            <div className="px-4 pt-3 md:px-6">
              <button
                onClick={() => navigate('/dashboard')}
                aria-label="Back to Home"
                className="-ml-1 inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                Back
              </button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
    </CashierPrintingProvider>
  );
};

export default DashboardLayout;
