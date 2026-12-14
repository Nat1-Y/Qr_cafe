import { tn } from "@/i18n";
import { t } from "@/i18n";
import React, { useEffect, useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { StoreInput as Input } from '@/components/store/store-cards';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Plus, Trash2, ArrowRight, Package } from "@/components/icons";
import { NormalizedInventoryItem, StockTransferFormData, MultiTransferLineItem } from '../types';
import api from '@/application';

interface StockTransferDialogProps {
  transferDialog: boolean;
  setTransferDialog: (open: boolean) => void;
  items: NormalizedInventoryItem[];
  isSubmitting?: boolean;
  transferData: StockTransferFormData;
  setTransferData: React.Dispatch<React.SetStateAction<StockTransferFormData>>;
  submitTransfer: (e: React.FormEvent) => void;
}

const emptyLine = (): MultiTransferLineItem => ({
  inventory_item_id: '',
  quantity: '',
  quantity_unit: 'base',
});

export const StockTransferDialog: React.FC<StockTransferDialogProps> = ({
  transferDialog,
  setTransferDialog,
  items,
  isSubmitting = false,
  transferData,
  setTransferData,
  submitTransfer,
}) => {
  const [locations, setLocations] = useState<any[]>([]);
  const [draftLine, setDraftLine] = useState<MultiTransferLineItem>(emptyLine());
  const [addError, setAddError] = useState('');
  const [itemQuery, setItemQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    if (!transferDialog) return;
    setDraftLine(emptyLine());
    setAddError('');
    setItemQuery('');
    api.stockLocations.getAll(false).then((res: any) => {
      const locs = res?.data?.data?.locations ?? res?.data?.locations ?? [];
      const normalized = (Array.isArray(locs) ? locs : [])
        .filter((l: any) => l.isActive !== false && l.is_active !== 0)
        .map((l: any) => ({
          ...l,
          // Use server remote ID so it matches stock_by_location[].location_id
          id: l.remoteId ?? l.remote_id ?? l.id,
        }));
      setLocations(normalized);
    }).catch(() => setLocations([]));
  }, [transferDialog]);

  // Auto-select default from_location when locations load and none is chosen
  useEffect(() => {
    if (!transferData.from_location && locations.length > 0) {
      const defaultLoc = locations.find((l: any) => l.is_default) ?? locations[0];
      if (defaultLoc) {
        setTransferData(p => ({ ...p, from_location: String(defaultLoc.id) }));
      }
    }
  }, [locations, transferData.from_location, setTransferData]);

  // Location ids are backend UUIDs — keep them as strings (parseInt would
  // mangle them and the stock lookup below would always miss).
  const fromLocationId = transferData.from_location || null;

  // Items already in the list (to prevent duplicates)
  const addedItemIds = new Set(transferData.lines.map(l => l.inventory_item_id));

  // Available items for the draft dropdown (not already added)
  const availableItems = items.filter(it => !addedItemIds.has(String(it.id)));

  const getStockAtLocation = (item: NormalizedInventoryItem, locId: string | null) => {
    if (!locId) return item.store_quantity ?? item.quantity ?? 0;
    const entry = Array.isArray((item as any).stock_by_location)
      ? ((item as any).stock_by_location as any[]).find(
          (s: any) => String(s.location_id) === String(locId),
        )
      : null;
    return entry ? entry.quantity : 0;
  };

  const fromLocName = locations.find(l => String(l.id) === transferData.from_location)?.name ?? '—';
  const toLocName = locations.find(l => String(l.id) === transferData.to_location)?.name ?? '—';

  // Search box for the item: name match, items that are here first, A to Z.
  const query = itemQuery.trim().toLowerCase();
  const matches = availableItems
    .filter(it => !query || it.name.toLowerCase().includes(query))
    .map(it => ({ item: it, have: Number(getStockAtLocation(it, fromLocationId)) || 0 }))
    .sort((a, b) => Number(b.have > 0) - Number(a.have > 0) || a.item.name.localeCompare(b.item.name))
    .slice(0, 50);

  const pickItem = (item: NormalizedInventoryItem) => {
    setAddError('');
    setItemQuery(item.name);
    setPickerOpen(false);
    setDraftLine(p => ({ ...p, inventory_item_id: String(item.id) }));
  };

  const draftItem = items.find(it => String(it.id) === draftLine.inventory_item_id);
  const draftPiecesPerUnit = Math.max(1, Number(draftItem?.pieces_per_unit || 1));
  const draftBaseQty =
    draftLine.quantity_unit === 'purchase'
      ? Number(draftLine.quantity || 0) * draftPiecesPerUnit
      : Number(draftLine.quantity || 0);
  const draftAvailable = draftItem ? getStockAtLocation(draftItem, fromLocationId) : 0;

  const handleAddLine = () => {
    setAddError('');
    if (!draftLine.inventory_item_id) { setAddError('Search for an item and pick it from the list.'); return; }
    const qty = parseFloat(draftLine.quantity);
    if (!Number.isFinite(qty) || qty <= 0) { setAddError('Enter an amount.'); return; }
    if (draftBaseQty > Number(draftAvailable)) {
      setAddError(`${fromLocName} only has ${draftAvailable} ${draftItem?.base_unit || 'pieces'}.`);
      return;
    }
    setTransferData(p => ({ ...p, lines: [...p.lines, { ...draftLine }] }));
    setDraftLine(emptyLine());
    setItemQuery('');
  };

  const handleRemoveLine = (idx: number) => {
    setTransferData(p => ({ ...p, lines: p.lines.filter((_, i) => i !== idx) }));
  };

  const updateLine = (idx: number, patch: Partial<MultiTransferLineItem>) => {
    setTransferData(p => ({
      ...p,
      lines: p.lines.map((l, i) => i === idx ? { ...l, ...patch } : l),
    }));
  };

  return (
    <Dialog open={transferDialog} onOpenChange={setTransferDialog}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Package className="h-5 w-5 text-primary" />
            Move items
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={submitTransfer} className="space-y-5">

          {/* ── Location row ── */}
          <div className="grid grid-cols-[1fr_auto_1fr] gap-3 items-end">
            <div className="space-y-1.5">
              <Label>From</Label>
              <select
                value={transferData.from_location}
                onChange={e => setTransferData(p => ({ ...p, from_location: e.target.value }))}
                className="h-10 rounded-field bg-muted/60 px-3.5 text-sm text-foreground outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50 w-full"
                required
              >
                <option value="">Pick a place</option>
                {locations.map((loc: any) => (
                  <option key={loc.id} value={loc.id}>{loc.name}</option>
                ))}
              </select>
            </div>

            <div className="pb-2 text-muted-foreground">
              <ArrowRight className="h-5 w-5" />
            </div>

            <div className="space-y-1.5">
              <Label>To</Label>
              <select
                value={transferData.to_location}
                onChange={e => setTransferData(p => ({ ...p, to_location: e.target.value }))}
                className="h-10 rounded-field bg-muted/60 px-3.5 text-sm text-foreground outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50 w-full"
                required
              >
                <option value="">Pick a place</option>
                {locations
                  .filter((loc: any) => String(loc.id) !== transferData.from_location)
                  .map((loc: any) => (
                    <option key={loc.id} value={loc.id}>{loc.name}</option>
                  ))}
              </select>
            </div>
          </div>

          {/* ── Add item row ── */}
          <div className="space-y-3 rounded-2xl bg-highlight/60 p-4">
            <p className="text-sm font-semibold text-foreground">Add items to move</p>

            {/* Item search */}
            <div className="space-y-1">
              <Label htmlFor="move-item-search">Item</Label>
              <Input
                id="move-item-search"
                role="combobox"
                aria-expanded={pickerOpen}
                aria-controls="move-item-list"
                autoComplete="off"
                value={itemQuery}
                placeholder="Search items…"
                onFocus={() => setPickerOpen(true)}
                onBlur={() => setPickerOpen(false)}
                onChange={e => {
                  setAddError('');
                  setItemQuery(e.target.value);
                  setPickerOpen(true);
                  setDraftLine(p => ({ ...p, inventory_item_id: '' }));
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && pickerOpen && matches.length > 0) {
                    e.preventDefault();
                    pickItem(matches[0].item);
                  } else if (e.key === 'Escape' && pickerOpen) {
                    e.stopPropagation();
                    setPickerOpen(false);
                  }
                }}
                className="bg-card"
              />
              {pickerOpen && (
                <ul id="move-item-list" role="listbox" aria-label="Items" className="max-h-56 overflow-y-auto rounded-2xl bg-card p-1 shadow-soft">
                  {matches.length === 0 ? (
                    <li className="px-3 py-2 text-sm text-muted-foreground">No items found</li>
                  ) : (
                    matches.map(({ item, have }) => (
                      <li key={item.id} role="option" aria-selected={String(item.id) === draftLine.inventory_item_id}>
                        <button
                          type="button"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => pickItem(item)}
                          className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-muted"
                        >
                          <span className="truncate font-medium text-foreground">{item.name}</span>
                          <span className={cn('shrink-0 text-xs', have > 0 ? 'text-muted-foreground' : 'text-[#c23a5b]')}>
                            {have} {item.base_unit || 'pcs'}
                          </span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>

            <div className="flex items-end gap-2">

              {/* Quantity */}
              <div className="min-w-0 flex-1 space-y-1">
                <Label>How many</Label>
                <Input
                  type="number"
                  step="any"
                  min="0.01"
                  value={draftLine.quantity}
                  onChange={e => { setAddError(''); setDraftLine(p => ({ ...p, quantity: e.target.value })); }}
                  placeholder="0"
                  className="bg-card"
                />
              </div>

              {/* Unit */}
              <div className="space-y-1">
                <Label className="block">Unit</Label>
                <select
                  value={draftLine.quantity_unit}
                  onChange={e => setDraftLine(p => ({ ...p, quantity_unit: e.target.value as 'base' | 'purchase' }))}
                  className="h-10 rounded-field bg-card px-3.5 text-sm text-foreground outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50"
                >
                  <option value="base">{draftItem?.base_unit || 'piece'}</option>
                  <option value="purchase">{draftItem?.unit || 'box'}</option>
                </select>
              </div>

              {/* Add button */}
              <Button type="button" className="h-10" onClick={handleAddLine}>
                <Plus />
                Add
              </Button>
            </div>

            {/* Inline preview for draft item */}
            {draftItem && draftLine.quantity && (
              <p className="text-xs text-muted-foreground">
                Moving <strong>{Number.isFinite(draftBaseQty) ? draftBaseQty : 0} {draftItem.base_unit || 'pieces'}</strong>. {fromLocName} has <strong>{draftAvailable}</strong> {draftItem.base_unit || 'pieces'}.
              </p>
            )}
            {draftItem?.transfer_link && (
              <p className="text-xs text-primary">
                Pack: the other place gets{' '}
                <strong>{draftItem.transfer_link.target_item_name ?? 'item inside'}</strong>
                {draftLine.quantity && Number.isFinite(draftBaseQty) ? (
                  <> — it gets <strong>
                    {draftBaseQty * Math.max(1, Number(draftItem.transfer_link.conversion_factor) || 1)}
                  </strong></>
                ) : (
                  <> (×{Math.max(1, Number(draftItem.transfer_link.conversion_factor) || 1)})</>
                )}
              </p>
            )}

            {addError && (
              <p className="text-xs text-destructive">{addError}</p>
            )}
          </div>

          {/* ── Line items list ── */}
          {transferData.lines.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">{t("Items to move ({linesCount})", { linesCount: transferData.lines.length })}</p>

              {/* Summary badge */}
              {transferData.from_location && transferData.to_location && (
                <div className="mb-2 flex items-center gap-1.5 text-xs">
                  <span className="rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">{fromLocName}</span>
                  <ArrowRight className="h-3 w-3 text-muted-foreground" />
                  <span className="rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">{toLocName}</span>
                </div>
              )}

              <div className="space-y-2">
                {transferData.lines.map((line, idx) => {
                  const lineItem = items.find(it => String(it.id) === line.inventory_item_id);
                  const linePpu = Math.max(1, Number(lineItem?.pieces_per_unit || 1));
                  const lineBaseQty = line.quantity_unit === 'purchase'
                    ? Number(line.quantity || 0) * linePpu
                    : Number(line.quantity || 0);
                  const lineAvail = lineItem ? getStockAtLocation(lineItem, fromLocationId) : 0;
                  const overStock = lineBaseQty > Number(lineAvail);

                  return (
                    <div key={idx} className={cn('flex items-center gap-3 rounded-2xl px-3 py-2.5', overStock ? 'bg-destructive-soft' : 'bg-muted/50')}>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium truncate">{lineItem?.name ?? 'Unknown'}</span>
                          {overStock && (
                            <Badge variant="destructive">{t("More than {fromLocName} has", { fromLocName })}</Badge>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">{t("{lineBaseQty} {value}{value2} · {fromLocName} has {lineAvail} {value}", { lineBaseQty, value: lineItem?.base_unit || t('pieces'), value2: line.quantity_unit === 'purchase' ? ` (${line.quantity} ${lineItem?.unit || t('box')})` : '', fromLocName, lineAvail })}</div>
                        {lineItem?.transfer_link && (
                          <div className="text-xs text-primary mt-0.5">{t("Received as {value} (+{value2})", { value: lineItem.transfer_link.target_item_name ?? 'item inside', value2: lineBaseQty * Math.max(1, Number(lineItem.transfer_link.conversion_factor) || 1) })}</div>
                        )}
                      </div>

                      {/* Inline qty edit */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Input
                          type="number"
                          step="any"
                          min="0.01"
                          value={line.quantity}
                          onChange={e => updateLine(idx, { quantity: e.target.value })}
                          className="h-10 w-20 bg-card"
                        />
                        <select
                          value={line.quantity_unit}
                          onChange={e => updateLine(idx, { quantity_unit: e.target.value as 'base' | 'purchase' })}
                          className="h-10 rounded-field bg-card px-3.5 text-sm text-foreground outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50"
                        >
                          <option value="base">{lineItem?.base_unit || 'piece'}</option>
                          <option value="purchase">{lineItem?.unit || 'box'}</option>
                        </select>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("Remove {value}", { value: lineItem?.name ?? 'item' })}
                          className="h-10 w-10 text-destructive hover:text-destructive"
                          onClick={() => handleRemoveLine(idx)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── Notes ── */}
          <div className="space-y-1.5">
            <Label>Notes (optional)</Label>
            <Input
              value={transferData.notes}
              onChange={e => setTransferData(p => ({ ...p, notes: e.target.value }))}
              placeholder="Why you are moving it, batch number, etc."
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setTransferDialog(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || transferData.lines.length === 0 || !transferData.from_location || !transferData.to_location}
            >
              {isSubmitting
                ? 'Moving…'
                : transferData.lines.length > 0
                  ? tn(transferData.lines.length, 'Move items ({n} item)', 'Move items ({n} items)')
                  : t('Move items')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default StockTransferDialog;
