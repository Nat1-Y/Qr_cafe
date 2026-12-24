import { useRef, useState } from 'react';
import { t, tn } from '@/i18n';
import toast from '@/i18n/toast';
import api from '@/application';
import { CheckCircle2, RefreshCw } from '@/components/icons';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useConfirmAllOn } from '@/hooks/useConfirmAllOn';
import { confirmableOrders, confirmAllOrders, totalToPay, type OrderToPay } from '@/lib/confirm-all';
import { formatETB } from '@/lib/format';
import {
  PaymentMethodPills,
  usePaymentMethods,
} from '@/pages/Dashboards/CashierDashboard/modals/ConfirmCashPaymentModal';

interface ConfirmAllProps {
  /** The orders on the screen now. */
  orders: OrderToPay[];
  /** Whose orders: "Table 4", a waiter's name, "All tables". */
  title: string;
  userId: string | number | undefined;
  onStart?: () => void;
  onDone: () => void;
}

/**
 * "Confirm all": every order on the cashier's screen is paid the same way.
 * Shown only when the owner turned it on (web dashboard, Order rules).
 */
export const ConfirmAll = ({ orders, title, userId, onStart, onDone }: ConfirmAllProps) => {
  const on = useConfirmAllOn();
  // The orders and title from when the window opened. Orders that come in
  // after that are not taken: the cashier has not seen them.
  const [opened, setOpened] = useState<{ ids: Set<string>; title: string } | null>(null);
  // The orders being paid now, kept still while the list behind gets shorter.
  const [paying, setPaying] = useState<OrderToPay[] | null>(null);
  const [done, setDone] = useState(0);
  const [method, setMethod] = useState('cash');
  const runningRef = useRef(false);
  const { paymentMethods, loadingMethods } = usePaymentMethods(opened !== null, method, setMethod);

  const ready = confirmableOrders(orders);
  const picked = paying ?? (opened ? ready.filter((o) => opened.ids.has(String(o.id))) : []);
  const busy = paying !== null;

  const takeOne = async (order: OrderToPay) => {
    const created = await api.payments.create({
      order_id: order.id,
      amount: order.total_amount,
      payment_method: method,
      status: 'paid',
      processed_by: userId,
    });
    const payment = (created as { data?: { data?: { payment?: { id?: string } } } })?.data?.data?.payment;
    if (payment?.id) await api.payments.confirm(payment.id, { processed_by: userId });
  };

  const confirm = async () => {
    if (runningRef.current || picked.length === 0) return;
    runningRef.current = true;
    setDone(0);
    setPaying(picked);
    onStart?.();
    const { paid, failed } = await confirmAllOrders(picked, takeOne, setDone);
    runningRef.current = false;
    setPaying(null);
    setOpened(null);
    if (failed === 0) toast.success(tn(paid, '{n} order paid', '{n} orders paid'));
    else if (paid === 0) toast.error("Couldn't take the payments. Please try again.");
    else toast.error(t('{paid} paid, {failed} not paid. Please try those again.', { paid, failed }));
    onDone();
  };

  return (
    <>
      {on && ready.length > 1 && (
        <Button
          onClick={() => {
            setMethod('cash');
            setOpened({ ids: new Set(ready.map((o) => String(o.id))), title });
          }}
        >
          <CheckCircle2 />
          Confirm all
        </Button>
      )}

      <Dialog open={opened !== null} onOpenChange={(o) => { if (!o && !busy) setOpened(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <p className="eyebrow">Confirm all</p>
            <DialogTitle className="text-[22px] leading-tight">{opened?.title}</DialogTitle>
            <DialogDescription>
              {tn(
                picked.length,
                "{n} order will be marked paid. You can't undo this.",
                "{n} orders will be marked paid. You can't undo this.",
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            <div className="flex items-baseline justify-between border-b border-dashed border-border pb-4">
              <span className="text-base font-semibold text-foreground">Total</span>
              <span className="text-kpi text-foreground">{formatETB(totalToPay(picked))}</span>
            </div>
            <div>
              <PaymentMethodPills
                paymentMethods={paymentMethods}
                loadingMethods={loadingMethods}
                paymentMethod={method}
                setPaymentMethod={setMethod}
                disabled={busy}
              />
              <p className="mt-2 text-meta text-muted-foreground">Used for all of these payments.</p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setOpened(null)}>
              Cancel
            </Button>
            <Button
              disabled={busy || picked.length === 0 || paymentMethods.length === 0}
              onClick={() => void confirm()}
            >
              {busy && <RefreshCw className="animate-spin" />}
              {busy
                ? t('Paying {done} of {total}…', { done: Math.min(done + 1, picked.length), total: picked.length })
                : tn(picked.length, 'Confirm {n} order', 'Confirm {n} orders')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
