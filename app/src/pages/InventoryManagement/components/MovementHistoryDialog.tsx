import { t } from "@/i18n";
import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { History, Minus, Plus, RefreshCw } from "@/components/icons";
import { cn } from '@/lib/utils';
import { historyTone, historyTypeLabel, qtyText, tones } from '@/components/store/store-theme';
import { InventoryMovement } from '../types';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

interface MovementHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  movements: InventoryMovement[];
  loading: boolean;
  itemName: string;
  // Used to show a location's name when a movement row only has its id.
  locations?: { id: string | number; name: string }[];
}

export const MovementHistoryDialog: React.FC<MovementHistoryDialogProps> = ({
  open,
  onOpenChange,
  movements,
  loading,
  itemName,
  locations = [],
}) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-5 w-5 text-primary" />
            <span>Item history</span>
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            Latest changes for <span className="font-semibold text-foreground">{itemName}</span>
          </DialogDescription>
        </DialogHeader>
        
        {loading ? (
          <div className="py-12 flex justify-center">
            <RefreshCw className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : movements.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground text-sm">
            No changes saved for this item yet.
          </div>
        ) : (
          <ul className="mt-2 space-y-2">
            {movements.map((m) => {
              const delta = Number(m.quantity_delta || 0);
              const up = delta > 0;
              const tone = historyTone[m.movement_type] ?? tones.sky;
              const place =
                m.location_name ||
                locations.find((l) => String(l.id) === String(m.location_id))?.name;
              return (
                <li key={m.id} className="flex items-start gap-3 rounded-2xl bg-muted/40 p-3">
                  <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl text-white', tone.bold)}>
                    {up ? <Plus className="size-4" /> : <Minus className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-sm font-semibold', tone.ink)}>{historyTypeLabel(m.movement_type)}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                      {place && <span className={cn('rounded-full px-2 py-0.5 font-semibold', tone.tile, tone.ink)}>{place}</span>}
                      {m.quantity_after != null && (
                        <span className="rounded-full bg-card px-2 py-0.5 font-medium text-foreground">{t("Left: {qtyText}", { qtyText: qtyText(Number(m.quantity_after)) })}</span>
                      )}
                      <span className="text-muted-foreground">
                        {m.created_at ? when(m.created_at) : '—'} · {m.user_name || 'System'}
                      </span>
                    </div>
                    {m.notes && <p className="mt-1 truncate text-xs text-muted-foreground" title={m.notes}>{m.notes}</p>}
                  </div>
                  <p className={cn('shrink-0 text-lg font-semibold tabular-nums', up ? 'text-[#17855c]' : 'text-[#c23a5b]')}>
                    {up ? '+' : '−'}
                    {qtyText(Math.abs(delta))}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default MovementHistoryDialog;
