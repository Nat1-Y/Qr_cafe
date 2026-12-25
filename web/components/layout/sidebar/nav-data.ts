import {
  GaugeIcon,
  ShoppingBagIcon,
  HomeIcon,
  PrinterIcon,
  BookOpenIcon,
  ReceiptTextIcon,
  CreditCardIcon,
  ScanLineIcon,
  CoffeeIcon,
  Coins as CoinsIcon,
  UtensilsCrossedIcon,
  SmartphoneIcon,
  WarehouseIcon,
  StoreIcon,
  UsersIcon,
  Building2Icon,
  BarChart3Icon,
  BanknoteIcon,
  WalletCardsIcon,
  WalletIcon,
  ShieldIcon,
  ShieldCheckIcon,
  MonitorSmartphoneIcon,
  ArmchairIcon,
  ScrollTextIcon,
  SlidersHorizontalIcon,
  ClipboardCheckIcon,
  SettingsIcon,
  SendIcon,
  TrendingUpIcon,
  CalculatorIcon,
  ChefHatIcon,
  BroomIcon,
  ShoppingCartIcon,
  TruckIcon,
  HistoryIcon,
  PackageCheckIcon,
  type IconType,
} from "@/components/icons";
import { getUser } from "@/lib/auth";
import { fbCheckOn } from "@/lib/purchase-steps";
import { can, isAllAccessRole, myStorekeeperPages, type ResourceId } from "@/lib/permissions";
import { storekeeperPageOf } from "@/lib/shared/role-rules";

// The one list of places in the staff dashboard. The side menu and the home
// page tiles are both drawn from it, so they always agree.

export type NavLink = {
  title: string;
  href: string;
  icon?: IconType;
  // Resource that gates this link. Links without one are always shown.
  resource?: ResourceId;
  // Only for owner/business_admin/super_admin, whatever the roles say
  // (e.g. the money summary on Home).
  ownerOnly?: boolean;
};

// Colours for an area: a pale wash and deeper ink for the side menu icon, and
// a bold solid fill for the home page card. Written out in full so Tailwind keeps them.
export type Tone = { tile: string; ink: string; dot: string; bold: string };

export const tones = {
  sky: { tile: "bg-[#e4f1fe]", ink: "text-[#0b72d0]", dot: "bg-[#0b72d0]", bold: "bg-[#0b72d0]" },
  mint: { tile: "bg-[#e1f6ee]", ink: "text-[#17855c]", dot: "bg-[#17855c]", bold: "bg-[#13875c]" },
  peach: { tile: "bg-[#fff0e4]", ink: "text-[#c4621b]", dot: "bg-[#c4621b]", bold: "bg-[#d9601a]" },
  lilac: { tile: "bg-[#efeafd]", ink: "text-[#6a4fc9]", dot: "bg-[#6a4fc9]", bold: "bg-[#6a4fc9]" },
  sun: { tile: "bg-[#fdf5d9]", ink: "text-[#9a6c00]", dot: "bg-[#9a6c00]", bold: "bg-[#b07a00]" },
  sea: { tile: "bg-[#e0f4f6]", ink: "text-[#0b7d86]", dot: "bg-[#0b7d86]", bold: "bg-[#0b7d86]" },
  rose: { tile: "bg-[#fdebef]", ink: "text-[#c23a5b]", dot: "bg-[#c23a5b]", bold: "bg-[#c9345a]" },
  berry: { tile: "bg-[#f8eafa]", ink: "text-[#9b3aa8]", dot: "bg-[#9b3aa8]", bold: "bg-[#9a3aa6]" },
  ocean: { tile: "bg-[#e6ecfd]", ink: "text-[#3a55c4]", dot: "bg-[#3a55c4]", bold: "bg-[#3d57c8]" },
} satisfies Record<string, Tone>;

export type NavArea = {
  title: string;
  /** One short, plain line under the title on the home tiles. */
  blurb: string;
  icon: IconType;
  tone: Tone;
  items: NavLink[];
  /** Page the home card opens (default: the first page). */
  home?: string;
  /** Not in the side menu for people who have the Home page: they open it from its home card. */
  homeOnly?: boolean;
};

export const homeLink: NavLink = {
  title: "Home",
  href: "/dashboard/home",
  icon: HomeIcon,
  ownerOnly: true,
};

export const ownerAreas: NavArea[] = [
  {
    title: "Daily work",
    blurb: "Orders, payments and tables",
    icon: ReceiptTextIcon,
    tone: tones.sky,
    // Owners open Daily work from its home card: one coloured card per page
    // below, and a tap opens that page right under the cards. Staff without
    // Home still get these links in the side menu.
    home: "/dashboard/daily",
    homeOnly: true,
    items: [
      { title: "My money", href: "/dashboard/payments/mine", icon: CoinsIcon, ownerOnly: true },
      { title: "Orders", href: "/dashboard/orders", icon: ReceiptTextIcon, resource: "orders" },
      { title: "Payments", href: "/dashboard/payments", icon: CreditCardIcon, resource: "payments" },
      { title: "Customer payments", href: "/dashboard/payments/customer", icon: SmartphoneIcon, resource: "payments" },
      { title: "Check receipts", href: "/dashboard/payments/check-receipts", icon: ScanLineIcon, ownerOnly: true },
      { title: "Items sold", href: "/dashboard/payments/items", icon: CoffeeIcon, resource: "items_sold" },
      { title: "Waiter earnings", href: "/dashboard/reports/waiters", icon: WalletIcon, resource: "reports" },
      { title: "Tables", href: "/dashboard/tables", icon: ArmchairIcon, resource: "tables" },
    ],
  },
  {
    // People who take now and pay later (እዳ). Owner only.
    title: "Debts",
    blurb: "Who owes you money",
    icon: WalletIcon,
    tone: tones.rose,
    items: [
      { title: "Debts", href: "/dashboard/debts", icon: WalletIcon, ownerOnly: true },
    ],
  },
  {
    // Money waiters get for each item they sell (set per menu item). Owner only.
    title: "Waiter wallet",
    blurb: "Money for waiters, per item sold",
    icon: WalletCardsIcon,
    tone: tones.sea,
    items: [
      { title: "Waiter wallet", href: "/dashboard/waiter-wallet", icon: WalletCardsIcon, ownerOnly: true },
    ],
  },
  {
    // Sales minus the cost percents (Rent 5%, Salaries 15%, ...) for each day.
    title: "Profit",
    blurb: "Sales minus expenses, every day",
    icon: TrendingUpIcon,
    tone: tones.mint,
    items: [
      { title: "Profit", href: "/dashboard/expenses/profit", icon: TrendingUpIcon, ownerOnly: true },
      { title: "Expense percents", href: "/dashboard/expenses/percents", icon: CalculatorIcon, ownerOnly: true },
      { title: "Expenses", href: "/dashboard/expenses", icon: BanknoteIcon, resource: "expenses" },
      { title: "Control person", href: "/dashboard/control-report", icon: ShieldCheckIcon, ownerOnly: true },
    ],
  },
  {
    title: "Menu",
    blurb: "Food, drinks and prices",
    icon: UtensilsCrossedIcon,
    tone: tones.peach,
    items: [
      { title: "Menu", href: "/dashboard/menu", icon: UtensilsCrossedIcon, resource: "menu" },
      { title: "Guest menu", href: "/dashboard/menu/guest", icon: SmartphoneIcon, resource: "menu" },
    ],
  },
  {
    // The cafe cleaning list: staff tap Done, the owner sees who did what.
    title: "Housekeeping",
    blurb: "Cleaning jobs for today",
    icon: BroomIcon,
    tone: tones.sea,
    items: [
      { title: "Housekeeping", href: "/dashboard/housekeeping", icon: BroomIcon, resource: "housekeeping" },
    ],
  },
  {
    // The home card opens the Store page; the side menu lists its pages.
    title: "Store",
    blurb: "Your stores and their items",
    icon: StoreIcon,
    tone: tones.sun,
    home: "/dashboard/store",
    items: [
      { title: "Store locations", href: "/dashboard/store/locations", icon: WarehouseIcon, resource: "inventory" },
      { title: "Store day book", href: "/dashboard/store/day-book", icon: BookOpenIcon, ownerOnly: true },
    ],
  },
  {
    // Buying: ask for items → approve → buy order → goods in → bill → pay.
    // One page that shows each person only the steps that are theirs.
    title: "Buying",
    blurb: "Ask, approve, buy and pay",
    icon: ShoppingCartIcon,
    tone: tones.berry,
    items: [
      { title: "Buying", href: "/dashboard/buying", icon: ShoppingCartIcon, resource: "procurement" },
    ],
  },
  {
    title: "People",
    blurb: "Staff and company accounts",
    icon: UsersIcon,
    tone: tones.mint,
    items: [
      { title: "Staff", href: "/dashboard/staff", icon: UsersIcon, resource: "staff" },
      { title: "Company accounts", href: "/dashboard/customers", icon: Building2Icon, resource: "customers" },
    ],
  },
  {
    title: "Reports",
    blurb: "Sales reports",
    icon: BarChart3Icon,
    tone: tones.lilac,
    items: [
      { title: "Reports", href: "/dashboard/reports", icon: BarChart3Icon, resource: "reports" },
    ],
  },
  {
    title: "Settings",
    blurb: "Rules, roles and devices",
    icon: SettingsIcon,
    tone: tones.sea,
    items: [
      { title: "All settings", href: "/dashboard/settings", icon: SettingsIcon, resource: "settings" },
      { title: "Order rules", href: "/dashboard/settings/preferences", icon: SlidersHorizontalIcon, resource: "settings" },
      { title: "Item requests", href: "/dashboard/settings/item-requests", icon: ClipboardCheckIcon, resource: "settings" },
      { title: "Request printing", href: "/dashboard/settings/request-printing", icon: PrinterIcon, ownerOnly: true },
      { title: "Order tablets", href: "/dashboard/settings/tablets", icon: ChefHatIcon, resource: "settings" },
      { title: "Telegram", href: "/dashboard/settings/telegram", icon: SendIcon, resource: "settings" },
      { title: "Payment types", href: "/dashboard/settings/payment-methods", icon: WalletCardsIcon, resource: "payment_methods" },
      { title: "Roles", href: "/dashboard/settings/roles", icon: ShieldIcon, resource: "roles" },
      { title: "Devices", href: "/dashboard/settings/devices", icon: MonitorSmartphoneIcon, resource: "devices" },
    ],
  },
];

// The platform team (super admin) has one short list, so it stays flat.
export const platformLinks: NavLink[] = [
  { title: "Summary", href: "/dashboard/overview", icon: GaugeIcon },
  { title: "Sales & reports", href: "/dashboard/monitoring", icon: BarChart3Icon },
  { title: "Businesses", href: "/dashboard/businesses", icon: ShoppingBagIcon },
  { title: "Users", href: "/dashboard/users", icon: UsersIcon },
  { title: "Devices", href: "/dashboard/devices", icon: MonitorSmartphoneIcon },
  { title: "Online payments", href: "/dashboard/payment-gateways", icon: WalletCardsIcon },
  { title: "Telegram bot", href: "/dashboard/telegram-bot", icon: SendIcon },
  { title: "Activity history", href: "/dashboard/audit", icon: ScrollTextIcon },
];

// The food & drinks manager keeps their own overview page at the top.
export const fbOverviewLink: NavLink = {
  title: "Food & drinks",
  href: "/dashboard/fb",
  icon: GaugeIcon,
};

// The F&B manager also sees everything the control person writes (cash
// taken, bono, expenses), like the owner.
export const fbControlLink: NavLink = {
  title: "Control person",
  href: "/dashboard/control-report",
  icon: ShieldCheckIcon,
};

// The F&B manager's Z report: each day's sales, ready to print.
export const fbZReportLink: NavLink = {
  title: "Z report",
  href: "/dashboard/reports/z-report",
  icon: ReceiptTextIcon,
  resource: "reports",
};

// The F&B manager checks bought goods, when the business has "F&B manager
// checks purchases" on (platform admin → Businesses).
export const fbCheckLink: NavLink = {
  title: "Purchases to check",
  href: "/dashboard/requests/check",
  icon: PackageCheckIcon,
};

// Storekeepers and purchasers get a tiny, fixed menu - nothing else.
export const storekeeperLinks: NavLink[] = [
  { title: "My stores", href: "/dashboard/store/locations", icon: WarehouseIcon },
  { title: "Items sold", href: "/dashboard/store/sold", icon: CoffeeIcon },
  { title: "Item request", href: "/dashboard/requests/items", icon: TruckIcon },
  { title: "Purchase request", href: "/dashboard/requests/purchase", icon: ShoppingCartIcon },
  { title: "History & report", href: "/dashboard/requests/history", icon: HistoryIcon },
];

export const purchaserLinks: NavLink[] = [
  { title: "To buy", href: "/dashboard/purchases", icon: ShoppingCartIcon },
  { title: "History & report", href: "/dashboard/requests/history", icon: HistoryIcon },
];

// The control person takes the cash at closing time: one page.
export const controlPersonLinks: NavLink[] = [
  { title: "Cash in", href: "/dashboard/cash-in", icon: BanknoteIcon },
  { title: "Expenses", href: "/dashboard/cash-in/expenses", icon: ReceiptTextIcon },
];

export type VisibleNav =
  | { kind: "platform"; links: NavLink[] }
  | { kind: "business"; top: NavLink[]; areas: NavArea[]; menuAreas: NavArea[] };

/**
 * What the signed-in person may open. Owners and business admins see it all;
 * everyone else only the pages their role can read (empty areas drop out).
 */
export function visibleNav(): VisibleNav {
  const role = getUser()?.role;
  if (role === "super_admin") return { kind: "platform", links: platformLinks };

  const all = isAllAccessRole(role);
  const allowed = (l: NavLink) =>
    all || (!l.ownerOnly && (!l.resource || can(l.resource, "read")));

  if (role === "storekeeper") {
    // Only the pages the owner gave this storekeeper.
    const mine = myStorekeeperPages();
    const top = storekeeperLinks.filter((l) => {
      const page = storekeeperPageOf(l.href);
      return !page || mine.includes(page);
    });
    return { kind: "business", top, areas: [], menuAreas: [] };
  }
  if (role === "purchaser") return { kind: "business", top: purchaserLinks, areas: [], menuAreas: [] };
  if (role === "control_person") return { kind: "business", top: controlPersonLinks, areas: [], menuAreas: [] };

  const top: NavLink[] = [];
  if (role === "fb_manager") top.push(fbOverviewLink);
  if (role === "fb_manager" && fbCheckOn()) top.push(fbCheckLink);
  if (role === "fb_manager") top.push(fbControlLink);
  if (role === "fb_manager" && allowed(fbZReportLink)) top.push(fbZReportLink);
  if (allowed(homeLink)) top.push(homeLink);

  const areas = ownerAreas
    .map((a) => ({ ...a, items: a.items.filter(allowed) }))
    .filter((a) => a.items.length > 0);

  // Areas reached from a home card leave the side menu when Home is there.
  const hasHome = top.includes(homeLink);
  const menuAreas = areas.filter((a) => !(a.homeOnly && hasHome));

  return { kind: "business", top, areas, menuAreas };
}

/** True when `pathname` is this link's page or one of its inner pages. */
export function isOn(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}
