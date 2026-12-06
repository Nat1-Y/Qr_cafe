"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { useStoreLinks } from "@/components/store/store-shell";
import { SectionCard } from "@/components/store/store-cards";

// Store management: one coloured card per tool.
export default function StoreManagePage() {
  const links = useStoreLinks();

  return (
    <div className="space-y-8">
      <PageHeader title="Store management" />

      <nav aria-label="Store tools" className="grid gap-5 sm:grid-cols-2">
        {links === null
          ? [...Array(4)].map((_, i) => <Skeleton key={i} className="min-h-48 rounded-card" />)
          : links.tools.map((t) => <SectionCard key={t.key} link={t} />)}
      </nav>

      {links && links.tools.length === 0 && (
        <p className="rounded-card bg-card p-6 text-center text-sm text-muted-foreground shadow-soft">
          No tools to show.
        </p>
      )}
    </div>
  );
}
