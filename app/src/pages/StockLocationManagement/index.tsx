import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin, Plus, Star, Warehouse } from '@/components/icons';
import PageHeader from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import OfflineBanner from '@/components/OfflineBanner';
import api from '@/application';
import { useSyncRefetch } from '@/hooks/useSyncRefetch';
import { LocationFormDialog } from './components/LocationFormDialog';
import useStockLocationData from './hooks/useStockLocationData';
import { PlaceCard, StoreNote, StorePage, StoreStat } from '@/components/store/store-cards';
import { placeStats, type ApiReply, type StockItemLike, type StorePlace } from '@/components/store/store-stock';
import { inventorySection, placeTones, tones } from '@/components/store/store-theme';
import type { StockLocation } from './types';

const toPlace = (l: StockLocation): StorePlace => ({
  id: l.id,
  name: l.name,
  slug: l.slug,
  kind: String(l.location_type || 'storage'),
  is_default: l.is_default,
  description: l.description,
  active: l.is_active,
});

export const StockLocationManagement: React.FC = () => {
  const navigate = useNavigate();
  const {
    loading,
    locations,
    mainCategories,
    dialogOpen,
    setDialogOpen,
    selectedLocation,
    formData,
    setFormData,
    saving,
    openAdd,
    openEdit,
    handleSubmit,
    handleDeactivate,
    syncStatus,
  } = useStockLocationData();

  // Items, for the numbers on each card.
  const [items, setItems] = useState<StockItemLike[] | null>(null);
  const loadItems = useCallback(() => {
    api.inventory
      .getAllItems()
      .then((res: ApiReply<{ items?: StockItemLike[] }>) => setItems(res?.data?.data?.items ?? []))
      .catch(() => setItems([]));
  }, []);
  useEffect(() => loadItems(), [loadItems]);
  useSyncRefetch(loadItems);

  // Main first, then the others; turned-off ones last.
  const sorted = useMemo(
    () =>
      [...locations].sort(
        (a, b) =>
          Number(!a.is_active) - Number(!b.is_active) ||
          Number(!a.is_default) - Number(!b.is_default) ||
          (a.display_order ?? 0) - (b.display_order ?? 0),
      ),
    [locations],
  );
  const places = useMemo(() => sorted.map(toPlace), [sorted]);
  const placeTone = useMemo(() => placeTones(places), [places]);
  const stats = useMemo(() => (items ? placeStats(places, items) : null), [places, items]);

  const active = locations.filter((l) => l.is_active);
  const main = locations.find((l) => l.is_default);

  return (
    <StorePage>
      <PageHeader
        title="Store locations"
        actions={
          <Button onClick={openAdd} disabled={!syncStatus.online}>
            <Plus />
            Add location
          </Button>
        }
      />

      <OfflineBanner online={syncStatus.online} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <StoreStat label="Locations in use" value={active.length} icon={Warehouse} tone={tones.sea} />
        <StoreStat label="Main location" value={main?.name ?? 'Not set'} icon={Star} tone={tones.sky} />
        <StoreStat label="Turned off" value={locations.length - active.length} icon={MapPin} tone={tones.lilac} />
      </div>

      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-56 rounded-card" />
          ))}
        </div>
      ) : places.length === 0 ? (
        <StoreNote>No locations yet. Tap "Add location" to add one.</StoreNote>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {sorted.map((loc, i) => {
            const place = places[i];
            const on = loc.is_active;
            return (
              <PlaceCard
                key={String(loc.id)}
                place={place}
                tone={placeTone[String(loc.id)]}
                stats={on ? stats?.[String(loc.id)] : undefined}
                onOpen={on ? () => navigate(`${inventorySection.href}?place=${encodeURIComponent(String(loc.id))}`) : undefined}
                onEdit={syncStatus.online ? () => openEdit(loc) : undefined}
                onDelete={on && !loc.is_default && syncStatus.online ? () => handleDeactivate(loc) : undefined}
                deleteLabel="Turn off"
              />
            );
          })}
        </div>
      )}

      <LocationFormDialog
        dialogOpen={dialogOpen}
        setDialogOpen={setDialogOpen}
        selectedLocation={selectedLocation}
        formData={formData}
        setFormData={setFormData}
        mainCategories={mainCategories}
        saving={saving}
        onSubmit={handleSubmit}
      />
    </StorePage>
  );
};

export default StockLocationManagement;
