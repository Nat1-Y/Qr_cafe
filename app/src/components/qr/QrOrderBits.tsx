import { t } from "@/i18n";
import { useCallback, useEffect, useState } from 'react';
import { BellRing, Check, Printer, QrCode, ReceiptText } from "@/components/icons";
import toast from "@/i18n/toast";
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api as httpApi } from '@/infrastructure/api/http-client';
import { orderSocket } from '@/infrastructure/realtime/order-socket';
import { playChime } from '@/shared/utils/chime';

interface QrOrderLike {
  source?: unknown;
  table_number?: unknown;
  meta?: unknown;
  is_printed?: unknown;
  employee_name?: unknown;
  waiter_name?: unknown;
}

/** "QR · Table 7", guest name and waiting/not-printed badges for a QR order. */
export function QrOrderBadges({ order }: { order: QrOrderLike }) {
  if (order?.source !== 'qr') return null;
  const meta = (order.meta ?? {}) as { awaiting_accept?: unknown; is_printed?: unknown };
  const waiter =
    (typeof order.employee_name === 'string' && order.employee_name) ||
    (typeof order.waiter_name === 'string' && order.waiter_name) ||
    '';
  const printedHere = Number(order.is_printed) === 1 || Number(meta.is_printed) === 1;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5">
      <Badge variant="info">
        <QrCode aria-hidden />
        QR{order.table_number != null ? ` · Table ${String(order.table_number)}` : ''}
      </Badge>
      {/* The queue line already shows the waiter; flag only tables with none. */}
      {waiter ? null : <Badge variant="warning">No waiter</Badge>}
      {meta.awaiting_accept === true ? (
        <Badge variant="warning">Waiting for a cashier to accept</Badge>
      ) : !printedHere ? (
        <Badge variant="warning">
          <Printer aria-hidden />
          Not printed yet
        </Badge>
      ) : null}
    </span>
  );
}

interface AssistRequest {
  id: string;
  type: 'call_waiter' | 'request_bill';
  table_number: number;
  table_label: string | null;
  waiter_name?: string | null;
  order_numbers: number[];
  created_at: string;
}

/**
 * Guest "Call waiter" / "Ask for the bill" requests from QR tables, live from
 * the order socket (loaded once on open so nothing raised earlier is missed).
 * "On it" clears the request on every screen.
 */
export function QrAssistAlerts() {
  const [requests, setRequests] = useState<AssistRequest[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await httpApi.get('/orders/assist-requests');
      const list = (res?.data?.data?.requests ?? []) as AssistRequest[];
      setRequests(list);
    } catch {
      // offline — live events still arrive when the socket reconnects
    }
  }, []);

  useEffect(() => {
    const kick = window.setTimeout(() => void load(), 0);
    const off = orderSocket.subscribeQrEvents((event) => {
      if (event.type === 'assist_request' && event.payload?.request) {
        const r = event.payload.request as AssistRequest;
        setRequests((prev) => [...prev.filter((x) => !(x.table_number === r.table_number && x.type === r.type)), r]);
        playChime();
        const who = r.waiter_name ? ` (${r.waiter_name})` : '';
        toast(`Table ${r.table_number}${who} ${r.type === 'request_bill' ? 'is asking for the bill' : 'is calling a waiter'}`, {
          duration: 5000,
        });
      } else if (event.type === 'assist_dismissed') {
        setRequests((prev) => prev.filter((x) => x.id !== event.payload?.id));
      }
    });
    return () => {
      window.clearTimeout(kick);
      off();
    };
  }, [load]);

  const dismiss = async (id: string) => {
    setRequests((prev) => prev.filter((x) => x.id !== id));
    try {
      await httpApi.post(`/orders/assist-requests/${encodeURIComponent(id)}/dismiss`);
    } catch {
      // it expires on its own; nothing else to do
    }
  };

  if (requests.length === 0) return null;
  return (
    <section aria-label="Guest requests" className="space-y-2">
      {requests.map((r) => {
        const bill = r.type === 'request_bill';
        const Icon = bill ? ReceiptText : BellRing;
        return (
          <div
            key={r.id}
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-card border border-warning/40 bg-warning-soft px-4 py-3 text-warning"
          >
            <Icon className="size-5 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 text-sm">
              <span className="font-semibold">{t("Table {table_number}{value}", { table_number: r.table_number, value: r.table_label ? ` (${r.table_label})` : '' })}</span>{' '}
              {bill ? 'is asking for the bill' : 'is calling a waiter'}
              {r.order_numbers.length ? ` · ${t('order {list}', { list: r.order_numbers.map((n) => `#${n}`).join(', ') })}` : ''}
              {` · ${r.waiter_name ? t("{name}'s table", { name: r.waiter_name }) : t('no waiter')}`}
            </p>
            <Button size="sm" variant="outline" onClick={() => void dismiss(r.id)}>
              <Check /> On it
            </Button>
          </div>
        );
      })}
    </section>
  );
}
