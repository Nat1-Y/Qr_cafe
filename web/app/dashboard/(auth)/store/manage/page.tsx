"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { useStoreLinks } from "@/components/store/store-shell";
import { SectionCard } from "@/components/store/store-cards";

// Store management: one coloured card per tool (move stock, history, packs, add many).
export default function StoreManagePage() {
  const links = useStoreLinks();

  return (
    <div className="space-y-8">
      <PageHeader
        title="Store management"
        description="Tools for looking after your store. Pick what you want to do."
      />

      <nav aria-label="Store tools" className="grid gap-5 sm:grid-cols-2">
        {links === null
          ? [...Array(4)].map((_, i) => <Skeleton key={i} className="min-h-48 rounded-card" />)
          : links.tools.map((t) => <SectionCard key={t.key} link={t} />)}
      </nav>

      {links && links.tools.length === 0 && (
        <p className="rounded-card bg-card p-6 text-center text-sm text-muted-foreground shadow-soft">
          You can&apos;t open any store tools. Ask the owner if you need one.
        </p>
      )}
    </div>
  );
}
