"use client";
/* eslint-disable react-hooks/set-state-in-effect -- forms reset when a dialog opens; lists reload when a filter changes */

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { BanknoteIcon, PlusIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { PAY_METHODS, toneOf } from "@/components/buying/buying-theme";
import { BackToBuying, EmptyCard, Letter, LoadingCards, timeText, todayStr, useBuyingMe } from "@/components/buying/buying-ui";
import { PayDialog } from "@/components/buying/buying-dialogs";
import type { Payment, Supplier } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";

const monthStart = () => `${todayStr().slice(0, 8)}01`;
const methodLabel = (m: string) => PAY_METHODS.find((x) => x.value === m)?.label ?? m;

export default function PaymentsPage() {
  const { me } = useBuyingMe();
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayStr());
  const [rows, setRows] = useState<Payment[] | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [paying, setPaying] = useState(false);

  const load = useCallback(() => {
    setRows(null);
    Buying.payments({ from, to })
      .then(setRows)
      .catch((e) => toast.error(friendlyError(e, "Couldn't load payments.")));
  }, [from, to]);
  useEffect(load, [load]);

  const total = useMemo(() => (rows ?? []).reduce((a, p) => a + p.amount, 0), [rows]);

  async function startPay() {
    try {
      setSuppliers(await Buying.suppliers());
      setPaying(true);
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <BackToBuying />
      <PageHeader
        title="Payments"
        description="Money paid to suppliers."
        action={
          me?.abilities.pay && (
            <Button onClick={startPay}>
              <PlusIcon /> Pay a supplier
            </Button>
          )
        }
      />
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm font-medium">
          From
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value || monthStart())} className="w-44" />
        </label>
        <label className="space-y-1 text-sm font-medium">
          To
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value || todayStr())} className="w-44" />
        </label>
      </div>
      <StoreStat label="Paid in these days" value={rows ? formatETB(total) : "…"} icon={BanknoteIcon} tone={tones.sea} />
      {rows === null ? (
        <LoadingCards />
      ) : rows.length === 0 ? (
        <EmptyCard icon={BanknoteIcon} tone={tones.sea} title="No payments in these days." />
      ) : (
        <ul className="space-y-2.5">
          {rows.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-card bg-card p-4 shadow-soft">
              <Letter text={p.supplier_name ?? "?"} tone={toneOf(p.supplier_id)} className="size-10 text-base" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">
                  {p.supplier_name} <span className="font-normal text-muted-foreground">· {p.code}</span>
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {timeText(p.paid_at)} · {methodLabel(p.method)}
                  {p.reference ? ` · ${p.reference}` : ""}
                  {p.created_by_name ? ` · by ${p.created_by_name}` : ""}
                  {p.in_expenses ? " · in expenses" : ""}
                </p>
              </div>
              <p className="text-lg font-semibold tabular-nums">{formatETB(p.amount)}</p>
            </li>
          ))}
        </ul>
      )}
      <PayDialog
        open={paying}
        suppliers={suppliers}
        onClose={() => setPaying(false)}
        onDone={() => {
          setPaying(false);
          load();
        }}
      />
    </div>
  );
}
