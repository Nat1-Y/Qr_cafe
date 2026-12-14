import { t } from "@/i18n";
import React, { useCallback, useEffect, useState } from 'react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Link2, Trash2, ArrowRight, Plus } from "@/components/icons";
import toast from "@/i18n/toast";
import { NormalizedInventoryItem, InventoryItemLink } from '../types';
import api from '@/application';
import { friendlyError } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { StoreNote } from '@/components/store/store-cards';
import { toneFor, tones } from '@/components/store/store-theme';

interface ItemLinksTabProps {
  items: NormalizedInventoryItem[];
  online: boolean;
  onChanged: () => void;
}

export const ItemLinksTab: React.FC<ItemLinksTabProps> = ({ items, online, onChanged }) => {
  const [links, setLinks] = useState<InventoryItemLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [factor, setFactor] = useState('1');

  const fetchLinks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.inventory.getLinks();
      const list = res?.data?.data?.links ?? res?.data?.links ?? [];
      setLinks(Array.isArray(list) ? list : []);
    } catch {
      setLinks([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchLinks(); }, [fetchLinks]);

  const linkedSourceIds = new Set(links.map(l => String(l.source_item_id)));
  const targetIds = new Set(links.map(l => String(l.target_item_id)));

  // Valid sources: not already a source, not already a target (no chains).
  const sourceOptions = items.filter(
    it => !linkedSourceIds.has(String(it.id)) && !targetIds.has(String(it.id)),
  );
  // Valid targets: not the chosen source and not a source themselves (no chains).
  const targetOptions = items.filter(
    it => String(it.id) !== sourceId && !linkedSourceIds.has(String(it.id)),
  );

  const sourceItem = items.find(it => String(it.id) === sourceId);
  const targetItem = items.find(it => String(it.id) === targetId);
  const factorNum = Math.max(1, Math.round(Number(factor) || 1));

  const handleCreate = async () => {
    if (!sourceId || !targetId) {
      toast.error('Pick both items.');
      return;
    }
    setSaving(true);
    try {
      await api.inventory.createLink({
        source_item_id: sourceId,
        target_item_id: targetId,
        conversion_factor: factorNum,
      });
      toast.success('Pack contents saved');
      setSourceId('');
      setTargetId('');
      setFactor('1');
      await fetchLinks();
      onChanged();
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (link: InventoryItemLink) => {
    try {
      await api.inventory.deleteLink(String(link.id));
      toast.success('Pack contents removed');
      await fetchLinks();
      onChanged();
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't remove it. Please try again."));
    }
  };

  const itemName = (id: string, fallback?: string | null) =>
    fallback ?? items.find(it => String(it.id) === id)?.name ?? 'Item';
  const unitOf = (id: string) => {
    const it = items.find(i => String(i.id) === id);
    return it?.base_unit || it?.unit || '';
  };

  const selectClass =
    'h-10 w-full rounded-field bg-card px-3.5 text-sm text-foreground shadow-soft outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50';

  return (
    <div className="space-y-6">
      <section className="rounded-card bg-card p-5 shadow-soft sm:p-6">
        <div className="mb-4 flex items-center gap-3">
          <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl text-white', tones.mint.bold)}>
            <Link2 className="size-5" />
          </span>
          <div>
            <h2 className="font-semibold text-foreground">Add pack contents</h2>
            <p className="text-sm text-muted-foreground">For example 1 crate = 24 bottles.</p>
          </div>
        </div>
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto_1fr_auto_auto]">
          <div className="space-y-1.5">
            <Label>Pack</Label>
            <select value={sourceId} onChange={e => setSourceId(e.target.value)} className={selectClass}>
              <option value="">Pick the pack</option>
              {sourceOptions.map(item => (
                <option key={item.id} value={String(item.id)}>{item.name}</option>
              ))}
            </select>
          </div>

          <div className="hidden pb-3 text-muted-foreground sm:block">
            <ArrowRight className="h-4 w-4" />
          </div>

          <div className="space-y-1.5">
            <Label>Item inside</Label>
            <select value={targetId} onChange={e => setTargetId(e.target.value)} className={selectClass}>
              <option value="">Pick the item inside</option>
              {targetOptions.map(item => (
                <option key={item.id} value={String(item.id)}>{item.name}</option>
              ))}
            </select>
          </div>

          <div className="w-28 space-y-1.5">
            <Label>How many</Label>
            <Input type="number" min="1" step="1" value={factor} onChange={e => setFactor(e.target.value)} />
          </div>

          <Button type="button" onClick={handleCreate} disabled={saving || !online}>
            <Plus />
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>

        {sourceItem && targetItem && (
          <p className="mt-3 text-sm text-muted-foreground">
            Moving 1 {sourceItem.base_unit || 'unit'} of <strong>{sourceItem.name}</strong> adds{' '}
            <strong>{factorNum} {targetItem.base_unit || 'unit'}</strong> of <strong>{targetItem.name}</strong>.
          </p>
        )}
      </section>

      {loading ? (
        <StoreNote>Loading…</StoreNote>
      ) : links.length === 0 ? (
        <StoreNote>No pack contents yet. Every item moves as it is.</StoreNote>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {links.map(link => {
            const pack = itemName(String(link.source_item_id), link.source_item_name);
            const inside = itemName(String(link.target_item_id), link.target_item_name);
            const tone = toneFor(String(link.source_item_id));
            const n = Math.max(1, Number(link.conversion_factor) || 1);
            return (
              <article key={link.id} aria-label={pack} className="flex flex-col overflow-hidden rounded-card bg-card shadow-soft">
                <header className={cn('flex items-center gap-3 p-5', tone.tile)}>
                  <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl text-lg font-semibold uppercase text-white', tone.bold)}>
                    {pack.trim().charAt(0) || '?'}
                  </span>
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold leading-tight text-foreground" title={pack}>{pack}</h3>
                    <p className={cn('mt-0.5 text-xs font-medium', tone.ink)}>Pack</p>
                  </div>
                </header>
                <div className="flex flex-1 flex-col gap-1 p-5">
                  <p className="text-sm text-muted-foreground">Holds</p>
                  <p className="text-foreground">
                    <span className="text-3xl font-semibold tabular-nums">{n}</span>{' '}
                    <span className="text-sm font-medium text-muted-foreground">{unitOf(String(link.target_item_id))}</span>
                  </p>
                  <p className="truncate font-semibold text-foreground" title={inside}>{inside}</p>
                </div>
                <footer className="flex justify-end bg-muted/40 px-3 py-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("Remove {pack}", { pack })}
                    title="Remove"
                    className="text-destructive hover:bg-destructive/10"
                    onClick={() => handleDelete(link)}
                    disabled={!online}>
                    <Trash2 />
                  </Button>
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ItemLinksTab;
