"use client";

import Link from "next/link";
import {
  BanknoteIcon,
  ChefHatIcon,
  ChevronRightIcon,
  DatabaseIcon,
  MonitorSmartphoneIcon,
  PrinterIcon,
  QrCodeIcon,
  SendIcon,
  ShoppingCartIcon,
  ShieldIcon,
  ClipboardCheckIcon,
  SlidersHorizontalIcon,
  UserIcon,
  WalletCardsIcon,
  type IconType,
} from "@/components/icons";

import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";

type SettingLink = {
  title: string;
  description: string;
  href: string;
  icon: IconType;
};

const SECTIONS: SettingLink[] = [
  {
    title: "Profile",
    description: "Your name, username, and password.",
    href: "/dashboard/profile",
    icon: UserIcon,
  },
  {
    title: "Order rules",
    description: "How the tills work at this branch.",
    href: "/dashboard/settings/preferences",
    icon: SlidersHorizontalIcon,
  },
  {
    title: "Item requests",
    description: "Who gives the final approval: you, or the store.",
    href: "/dashboard/settings/item-requests",
    icon: ClipboardCheckIcon,
  },
  {
    title: "Request printing",
    description: "Pick the printer for item requests and purchase requests.",
    href: "/dashboard/settings/request-printing",
    icon: PrinterIcon,
  },
  {
    title: "QR ordering",
    description: "Guests order from their table by scanning a code.",
    href: "/dashboard/settings/qr-ordering",
    icon: QrCodeIcon,
  },
  {
    title: "Order tablets",
    description: "Kitchen and bar orders on a tablet instead of paper.",
    href: "/dashboard/settings/tablets",
    icon: ChefHatIcon,
  },
  {
    title: "Telegram",
    description: "Sales reports and alerts on Telegram, for you and your staff.",
    href: "/dashboard/settings/telegram",
    icon: SendIcon,
  },
  {
    title: "Cash in",
    description: "Let the control person see and take the cash after closing.",
    href: "/dashboard/settings/cash-in",
    icon: BanknoteIcon,
  },
  {
    title: "Purchase steps",
    description: "Workflow A: you price each item, the purchaser ticks what was bought.",
    href: "/dashboard/settings/purchase-steps",
    icon: ShoppingCartIcon,
  },
  {
    title: "Payment types",
    description: "The ways customers can pay.",
    href: "/dashboard/settings/payment-methods",
    icon: WalletCardsIcon,
  },
  {
    title: "Roles",
    description: "What each staff role can do.",
    href: "/dashboard/settings/roles",
    icon: ShieldIcon,
  },
  {
    title: "Devices",
    description: "Tills and phones set up for this branch.",
    href: "/dashboard/settings/devices",
    icon: MonitorSmartphoneIcon,
  },
  {
    title: "Delete old data",
    description: "Delete orders and payments for this branch for good.",
    href: "/dashboard/settings/data-management",
    icon: DatabaseIcon,
  },
];

export default function SettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="How this business runs: payments, roles and devices."
      />

      <Card className="gap-0 overflow-hidden py-0">
        <ul className="divide-y divide-border">
          {SECTIONS.map((s) => (
            <li key={s.href}>
              <Link
                href={s.href}
                className="group flex items-center gap-4 px-5 py-4 transition-colors outline-none hover:bg-row-hover focus-visible:ring-4 focus-visible:ring-ring focus-visible:ring-inset">
                <s.icon className="size-5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-foreground">{s.title}</span>
                  <span className="block text-sm text-muted-foreground">{s.description}</span>
                </span>
                <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
