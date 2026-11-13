"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PlusIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/data-table";
import { apiFetch } from "@/lib/api";
import { formatETB, humanize } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { BrandBadge } from "@/components/brand/brand-badge";
import { businessLogoSrc, type BrandInfo } from "@/lib/branding";

type Business = {
  id: string;
  name: string;
  slug: string;
  plan: string;
  max_branches: number | null;
  is_active: boolean;
  branch_count: number;
  user_count: number;
  order_count: number;
  revenue: number;
  brand?: BrandInfo;
};

const columns: Column<Business>[] = [
  {
    key: "name",
    label: "Name",
    searchValue: (b) => `${b.name} ${b.slug}`,
    render: (b) => (
      <Link href={`/dashboard/businesses/${b.id}`} className="group inline-flex items-center gap-3 font-medium">
        <BrandBadge src={businessLogoSrc(b.id, b.brand)} name={b.name} className="size-8 text-xs" />
        <span className="group-hover:underline">{b.name}</span>
        {b.brand?.color ? (
          <span aria-hidden title={b.brand.color.toUpperCase()} className="size-2.5 rounded-full" style={{ background: b.brand.color }} />
        ) : null}
      </Link>
    ),
  },
  { key: "plan", label: "Package", render: (b) => humanize(b.plan) },
  {
    key: "branch_count",
    label: "Branches",
    sortable: true,
    sortValue: (b) => b.branch_count,
    render: (b) => (
      <>
        {b.branch_count}
        {b.max_branches != null && (
          <span className="text-muted-foreground"> / {b.max_branches}</span>
        )}
      </>
    ),
  },
  {
    key: "user_count",
    label: "Users",
    sortable: true,
    sortValue: (b) => b.user_count,
    render: (b) => b.user_count,
  },
  {
    key: "order_count",
    label: "Orders",
    sortable: true,
    sortValue: (b) => b.order_count,
    render: (b) => b.order_count.toLocaleString(),
  },
  {
    key: "revenue",
    label: "Money in",
    sortable: true,
    sortValue: (b) => b.revenue,
    render: (b) => <span className="font-medium">{formatETB(b.revenue)}</span>,
  },
  {
    key: "is_active",
    label: "Status",
    searchValue: (b) => (b.is_active ? "active" : "suspended"),
    render: (b) => <StatusBadge active={b.is_active} />,
  },
];

export default function BusinessesPage() {
  const [rows, setRows] = useState<Business[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<Business[]>("/platform/businesses")
      .then(setRows)
      .catch((e) => toast.error(friendlyError(e)))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Businesses</h1>
          <p className="text-muted-foreground text-sm">
            All owners and their cafes.
          </p>
        </div>
        <Button asChild>
          <Link href="/dashboard/businesses/new">
            <PlusIcon />
            New business
          </Link>
        </Button>
      </div>

      <DataTable<Business>
        columns={columns}
        rows={rows}
        loading={loading}
        searchKeys={["name", "plan"]}
        searchPlaceholder="Search businesses…"
        emptyMessage="No businesses yet. Add your first one."
        filters={[
          {
            key: "plan",
            label: "Package",
            options: [
              { value: "free", label: "Free" },
              { value: "basic", label: "Basic" },
              { value: "pro", label: "Pro" },
              { value: "enterprise", label: "Enterprise" },
            ],
          },
          {
            key: "is_active",
            label: "Status",
            options: [
              { value: "active", label: "Active" },
              { value: "suspended", label: "Paused" },
            ],
            match: (b, v) => (v === "active" ? b.is_active : !b.is_active),
          },
        ]}
      />
    </div>
  );
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium " +
        (active
          ? "bg-success-soft text-success"
          : "bg-muted text-muted-foreground")
      }>
      {active ? "Active" : "Paused"}
    </span>
  );
}
