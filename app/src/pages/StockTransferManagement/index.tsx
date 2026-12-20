import { t as tx } from '@/i18n';
import React, { useMemo } from 'react';
import { ArrowLeftRight, ArrowRight, CheckCircle2, Clock, Printer } from '@/components/icons';
import PageHeader from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import OfflineBanner from '@/components/OfflineBanner';
import { cn } from '@/lib/utils';
import { humanize } from '@/lib/format';
import useInventoryData from '../InventoryManagement/hooks/useInventoryData';
import StockTransferDialog from '../InventoryManagement/components/StockTransferDialog';
import type { StockTransfer } from '../InventoryManagement/types';
import { Pager, StoreNote, StorePage, StoreStat } from '@/components/store/store-cards';
import { moveStatus, placeTones, plural, qtyText, tones, type Tone } from '@/components/store/store-theme';

const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

function PlaceTag({ name, tone }: { name?: string; tone?: Tone }) {
  return (
    <span className={cn('min-w-0 truncate rounded-full px-3 py-1 text-sm font-semibold', tone ? cn(tone.tile, tone.ink) : 'bg-muted text-foreground')}>
      {name || '—'}
    </span>
  );
}

type MoveLine = NonNullable<StockTransfer['items']>[number] & {
  item_name?: string | null;
  meta?: { received_as_name?: string | null } | null;
};
type Move = Omit<StockTransfer, 'items'> & {
  items?: MoveLine[];
  created_by_name?: string | null;
  received_by_name?: string | null;
  received_at?: string | null;
};

function MoveCard({
  t,
  itemName,
  placeTone,
  onReceive,
  onPrint,
}: {
  t: Move;
  itemName: (id: string | number) => string | undefined;
  placeTone: Record<string, Tone>;
  onReceive?: () => void;
  onPrint: () => void;
}) {
  const status = moveStatus[t.status] ?? { label: humanize(t.status), pill: 'bg-muted text-muted-foreground' };
  const lines = t.items ?? [];
  const names = lines.map((l) => {
    const name = l.item_name ?? itemName(l.inventory_item_id) ?? 'Item';
    const into = l.meta?.received_as_name ? ` → ${l.meta.received_as_name}` : '';
    return `${name} ${qtyText(Number(l.quantity))}${into}`;
  });

  return (
    <article
      aria-label={`${t.from_location_name ?? ''} to ${t.to_location_name ?? ''}`}
      className="flex flex-col overflow-hidden rounded-card bg-card shadow-soft">
      <div className="flex flex-1 flex-col gap-4 p-5">
        <span className={cn('self-start rounded-full px-3 py-1 text-xs font-semibold', status.pill)}>{status.label}</span>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <PlaceTag name={t.from_location_name} tone={placeTone[String(t.from_location_id)]} />
          <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
          <PlaceTag name={t.to_location_name} tone={placeTone[String(t.to_location_id)]} />
        </div>
        <div>
          <p className="text-2xl font-semibold leading-tight text-foreground tabular-nums">{plural(lines.length, 'item')}</p>
          {names.length > 0 && (
            <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">
              {names.slice(0, 4).join(', ')}
              {names.length > 4 && ` +${names.length - 4}`}
            </p>
          )}
          {t.notes && <p className="mt-1 text-sm text-muted-foreground">Note: {t.notes}</p>}
        </div>
        <div className="space-y-0.5 text-xs text-muted-foreground">
          <p>
            {t.created_by_name ? tx("Sent {when} by {name}", { when: when(t.created_at), name: t.created_by_name }) : tx("Sent {when}", { when: when(t.created_at) })}
          </p>
          {t.received_at && (
            <p>
              {t.received_by_name ? tx("Received {when} by {name}", { when: when(t.received_at), name: t.received_by_name }) : tx("Received {when}", { when: when(t.received_at) })}
            </p>
          )}
        </div>
      </div>
      <footer className="flex items-center gap-1 bg-muted/40 px-3 py-2">
        {onReceive && (
          <Button size="sm" className={cn('text-white shadow-none hover:brightness-110', tones.mint.bold)} onClick={onReceive}>
            <CheckCircle2 />
            Receive
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onClick={onPrint}>
          <Printer />
          Print
        </Button>
      </footer>
    </article>
  );
}

export const StockTransferManagement: React.FC = () => {
  const {
    loading,
    transfers,
    transferDialog,
    setTransferDialog,
    transferData,
    setTransferData,
    normalizedItems,
    stockLocations,
    openTransfer,
    submitTransfer,
    isSubmittingTransfer,
    receiveTransfer,
    printTransferReceipts,
    syncStatus,
    transferPage,
    transferTotalPages,
    transferStats,
    setTransferPage,
  } = useInventoryData();

  const placeTone = useMemo(() => placeTones(stockLocations), [stockLocations]);
  const nameById = useMemo(() => {
    const m = new Map<string, string>();
    normalizedItems.forEach((i) => m.set(String(i.id), i.name));
    return m;
  }, [normalizedItems]);

  return (
    <StorePage>
      <PageHeader
        title="Move items"
        actions={
          <Button onClick={() => openTransfer()} disabled={!syncStatus.online}>
            <ArrowLeftRight />
            Move items
          </Button>
        }
      />

      <OfflineBanner online={syncStatus.online} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <StoreStat label="All moves" value={Number(transferStats?.total ?? transfers.length)} icon={ArrowLeftRight} tone={tones.sky} />
        <StoreStat label="Not received yet" value={Number(transferStats?.sent ?? 0)} icon={Clock} tone={tones.sun} />
        <StoreStat label="Received" value={Number(transferStats?.received ?? 0)} icon={CheckCircle2} tone={tones.mint} />
      </div>

      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-56 rounded-card" />
          ))}
        </div>
      ) : transfers.length === 0 ? (
        <StoreNote>No items moved yet.</StoreNote>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {transfers.map((t) => (
            <MoveCard
              key={t.id}
              t={t as Move}
              itemName={(id) => nameById.get(String(id))}
              placeTone={placeTone}
              onReceive={t.status === 'sent' && syncStatus.online ? () => receiveTransfer(t) : undefined}
              onPrint={() => printTransferReceipts(t)}
            />
          ))}
        </div>
      )}

      <Pager page={transferPage} pages={transferTotalPages} onPage={setTransferPage} />

      <StockTransferDialog
        transferDialog={transferDialog}
        setTransferDialog={setTransferDialog}
        items={normalizedItems}
        isSubmitting={isSubmittingTransfer}
        transferData={transferData}
        setTransferData={setTransferData}
        submitTransfer={submitTransfer}
      />
    </StorePage>
  );
};

export default StockTransferManagement;
