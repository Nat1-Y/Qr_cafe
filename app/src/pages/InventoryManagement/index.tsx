import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeftRight, Package, Plus, Printer, RefreshCw, Warehouse, XCircle } from '@/components/icons';
import PageHeader from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import OfflineBanner from '@/components/OfflineBanner';
import useInventoryData from './hooks/useInventoryData';
import InventoryFormDialog from './components/InventoryFormDialog';
import InventoryQtyDialog from './components/InventoryQtyDialog';
import StockTransferDialog from './components/StockTransferDialog';
import MovementHistoryDialog from './components/MovementHistoryDialog';
import { NormalizedInventoryItem } from './types';
import { printInventoryLocationReceipt } from '@/utils/receiptPrinter';
import { ItemCard, PlaceChip, StoreNote, StorePage, StoreStat } from '@/components/store/store-cards';
import { keptAt, minAt, overallMin, qtyAt, toPlace, totalQty, type StorePlace } from '@/components/store/store-stock';
import { placeTones, plural, toneFor, tones } from '@/components/store/store-theme';

const PAGE = 48;

export const InventoryManagement: React.FC = () => {
  const {
    loading,
    searchTerm,
    setSearchTerm,
    editDialog,
    setEditDialog,
    qtyDialog,
    setQtyDialog,
    transferDialog,
    setTransferDialog,
    isAdding,
    selectedItem,
    setSelectedItem,
    formData,
    setFormData,
    qtyData,
    setQtyData,
    transferData,
    setTransferData,
    stockLocations,
    fetchAll,
    normalizedItems,
    filtered,
    lowStockCount,
    openAdd,
    openEdit,
    openQty,
    openHistory,
    openTransfer,
    isSubmittingForm,
    isSubmittingTransfer,
    submitForm,
    submitQty,
    submitTransfer,
    deleteItem,
    syncStatus,
    movements,
    movementLoading,
  } = useInventoryData({ moves: false });

  // "See items" on a location card opens this page with ?place=<id>.
  const [params, setParams] = useSearchParams();
  const placeId = params.get('place');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);

  const places = useMemo(() => stockLocations.filter((l) => l.active !== false).map(toPlace), [stockLocations]);
  const placeTone = useMemo(() => placeTones(places), [places]);
  const place = places.find((p) => String(p.id) === placeId) ?? null;
  const hookLocation = stockLocations.find((l) => String(l.id) === placeId) ?? null;

  const pickPlace = (id: string | null) => {
    setShown(PAGE);
    const next = new URLSearchParams(params);
    if (id) next.set('place', id);
    else next.delete('place');
    setParams(next, { replace: true });
  };

  const rows = useMemo(() => {
    let list = place ? filtered.filter((item) => keptAt(item, place)) : filtered;
    if (onlyInStock) list = list.filter((item) => (place ? qtyAt(item, place.id) : totalQty(item)) > 0);
    return list;
  }, [filtered, place, onlyInStock]);

  const emptyCount = useMemo(() => normalizedItems.filter((i) => totalQty(i) <= 0).length, [normalizedItems]);

  /** Open "Change amount" for one item in one location. */
  const changeAt = (item: NormalizedInventoryItem, at: StorePlace) => {
    setSelectedItem(item);
    setQtyData({
      mode: 'set',
      location: '',
      location_id: at.id,
      quantity: String(qtyAt(item, at.id)),
      delta: '',
      quantity_unit: 'base',
    });
    setQtyDialog(true);
  };

  const showHistory = async (item: NormalizedInventoryItem) => {
    await openHistory(item);
    setHistoryOpen(true);
  };

  return (
    <StorePage>
      <PageHeader
        title="Inventory"
        actions={
          <>
            <Button variant="outline" onClick={fetchAll}>
              <RefreshCw />
              Refresh
            </Button>
            <Button variant="outline" onClick={openTransfer} disabled={!syncStatus.online}>
              <ArrowLeftRight />
              Move items
            </Button>
            <Button onClick={() => openAdd((place?.id ?? null) as number | null)} disabled={!syncStatus.online}>
              <Plus />
              New item
            </Button>
          </>
        }
      />

      <OfflineBanner online={syncStatus.online} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StoreStat label="Items" value={normalizedItems.length} icon={Package} tone={tones.peach} />
        <StoreStat label="Running low" value={lowStockCount} icon={AlertTriangle} tone={tones.sun} />
        <StoreStat label="Empty" value={emptyCount} icon={XCircle} tone={tones.rose} />
        <StoreStat label="Locations" value={places.length} icon={Warehouse} tone={tones.sea} />
      </div>

      <div role="tablist" aria-label="Locations" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <PlaceChip label="All locations" active={!place} onClick={() => pickPlace(null)} />
        {places.map((p) => (
          <PlaceChip
            key={String(p.id)}
            label={p.name}
            tone={placeTone[String(p.id)]}
            active={String(p.id) === placeId}
            onClick={() => pickPlace(String(p.id))}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            setShown(PAGE);
          }}
          placeholder="Search items…"
          wrapperClassName="w-full sm:max-w-xs"
        />
        <label className="flex h-10 cursor-pointer items-center gap-2 rounded-full bg-card px-4 text-sm font-medium shadow-soft">
          <input
            type="checkbox"
            checked={onlyInStock}
            onChange={(e) => setOnlyInStock(e.target.checked)}
            className="h-4 w-4 accent-[#0b72d0]"
          />
          Only in stock
        </label>
        {hookLocation && (
          <Button variant="outline" onClick={() => printInventoryLocationReceipt(hookLocation, normalizedItems)}>
            <Printer />
            Print list
          </Button>
        )}
      </div>

      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-64 rounded-card" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <StoreNote>
          {normalizedItems.length === 0
            ? 'No items yet. Tap "New item" to add one.'
            : onlyInStock
              ? 'Nothing is in stock here.'
              : 'No items match.'}
        </StoreNote>
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {rows.slice(0, shown).map((item) => {
              const lines = place
                ? undefined
                : places
                    .filter((p) => keptAt(item, p) && (item.stock_by_location?.length ?? 0) > 0)
                    .map((p) => ({ place: p, tone: placeTone[String(p.id)], qty: qtyAt(item, p.id) }));
              return (
                <ItemCard
                  key={item.id}
                  item={item}
                  tone={place ? placeTone[String(place.id)] : toneFor(item.id)}
                  qty={place ? qtyAt(item, place.id) : totalQty(item)}
                  min={place ? minAt(item, place) : overallMin(item)}
                  places={lines}
                  onChange={() => (place ? changeAt(item, place) : openQty(item))}
                  onChangeAt={(p) => changeAt(item, p)}
                  onHistory={() => showHistory(item)}
                  onEdit={syncStatus.online ? () => openEdit(item) : undefined}
                  onDelete={syncStatus.online ? () => deleteItem(item) : undefined}
                />
              );
            })}
          </div>
          {rows.length > shown && (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => setShown((n) => n + PAGE)}>
                Show more ({plural(rows.length - shown, 'item')} left)
              </Button>
            </div>
          )}
        </>
      )}

      <InventoryFormDialog
        editDialog={editDialog}
        setEditDialog={setEditDialog}
        isAdding={isAdding}
        isSubmitting={isSubmittingForm}
        formData={formData}
        setFormData={setFormData}
        submitForm={submitForm}
        stockLocations={stockLocations}
      />

      <InventoryQtyDialog
        qtyDialog={qtyDialog}
        setQtyDialog={setQtyDialog}
        selectedItem={selectedItem}
        qtyData={qtyData}
        setQtyData={setQtyData}
        submitQty={submitQty}
        stockLocations={stockLocations}
      />

      <StockTransferDialog
        transferDialog={transferDialog}
        setTransferDialog={setTransferDialog}
        items={normalizedItems}
        isSubmitting={isSubmittingTransfer}
        transferData={transferData}
        setTransferData={setTransferData}
        submitTransfer={submitTransfer}
      />

      <MovementHistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        movements={movements}
        loading={movementLoading}
        itemName={selectedItem?.name || ''}
        locations={stockLocations}
      />
    </StorePage>
  );
};

export default InventoryManagement;
