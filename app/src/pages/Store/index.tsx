import React, { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2 } from '@/components/icons';
import PageHeader from '@/components/layout/PageHeader';
import { Skeleton } from '@/components/ui/skeleton';
import OfflineBanner from '@/components/OfflineBanner';
import { cn } from '@/lib/utils';
import useInventoryData from '../InventoryManagement/hooks/useInventoryData';
import { PlaceCard, SectionCard, SectionHead, StoreNote, StorePage } from '@/components/store/store-cards';
import { isLowOverall, overallMin, placeStats, toPlace, totalQty } from '@/components/store/store-stock';
import {
  inventorySection,
  locationsSection,
  manageSection,
  placeTones,
  plural,
  qtyText,
  statusTone,
  stockStatus,
  toneFor,
} from '@/components/store/store-theme';
export const StoreOverview: React.FC = () => {
  const navigate = useNavigate();
  const { loading, normalizedItems: items, stockLocations, lowStockCount, transferStats, syncStatus } = useInventoryData();

  const places = useMemo(() => stockLocations.filter((l) => l.active !== false).map(toPlace), [stockLocations]);
  const stats = useMemo(() => placeStats(places, items), [places, items]);
  const placeTone = useMemo(() => placeTones(places), [places]);
  const waiting = Number(transferStats?.sent ?? 0);

  // Empty first, then the lowest; only items with a warning level or none left.
  const low = useMemo(
    () =>
      items
        .filter((i) => isLowOverall(i) || totalQty(i) <= 0)
        .sort((a, b) => Number(!(overallMin(a) > 0)) - Number(!(overallMin(b) > 0)) || totalQty(a) - totalQty(b)),
    [items],
  );

  return (
    <StorePage>
      <PageHeader title="Store" />
      <OfflineBanner online={syncStatus.online} />

      <nav aria-label="Store sections" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <SectionCard
          link={inventorySection}
          value={loading ? '…' : plural(items.length, 'item')}
          detail={!loading && lowStockCount > 0 ? `${lowStockCount} running low` : undefined}
        />
        <SectionCard link={locationsSection} value={loading ? '…' : plural(places.length, 'location')} />
        <SectionCard link={manageSection} detail={waiting > 0 ? `${plural(waiting, 'move')} to receive` : undefined} />
      </nav>

      <section className="space-y-3">
        <SectionHead title="Running low" to={inventorySection.href} linkText="All items" />
        {loading ? (
          <Skeleton className="h-24 rounded-card" />
        ) : low.length === 0 ? (
          <div className="flex items-center gap-3 rounded-card bg-[#e1f6ee] p-5 text-[#17855c]">
            <CheckCircle2 className="size-6 shrink-0" />
            <p className="font-medium">All items have enough stock.</p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {low.slice(0, 8).map((item) => {
              const qty = totalQty(item);
              const s = statusTone[stockStatus(qty, overallMin(item))];
              const tone = toneFor(item.id);
              return (
                <Link
                  key={item.id}
                  to={inventorySection.href}
                  className="flex items-center gap-3 rounded-card bg-card p-4 shadow-soft outline-none transition-transform focus-visible:ring-4 focus-visible:ring-ring motion-safe:hover:-translate-y-0.5">
                  <span className={cn('grid size-10 shrink-0 place-items-center rounded-2xl font-semibold uppercase text-white', tone.bold)}>
                    {item.name.trim().charAt(0) || '?'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-foreground">{item.name}</p>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      {qtyText(qty)} {item.base_unit}
                    </p>
                  </div>
                  <span className={cn('shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold', s.pill)}>{s.label}</span>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <SectionHead title="Store locations" to={locationsSection.href} linkText="See all" />
        {loading ? (
          <Skeleton className="h-48 rounded-card" />
        ) : places.length === 0 ? (
          <StoreNote>
            No locations yet.{' '}
            <Link to={locationsSection.href} className="font-semibold text-primary hover:underline">
              Add one
            </Link>
          </StoreNote>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {places.map((p) => (
              <PlaceCard
                key={String(p.id)}
                place={p}
                tone={placeTone[String(p.id)]}
                stats={stats[String(p.id)]}
                onOpen={() => navigate(`${inventorySection.href}?place=${encodeURIComponent(String(p.id))}`)}
              />
            ))}
          </div>
        )}
      </section>
    </StorePage>
  );
};

export default StoreOverview;
