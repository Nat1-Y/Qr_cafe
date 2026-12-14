"use client";

import { t } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import { AlertTriangleIcon, ReceiptTextIcon, WalletIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { toneOf } from "@/components/buying/buying-theme";
import { BackToBuying, EmptyCard, Letter, LoadingCards, dayText, useBuyingMe } from "@/components/buying/buying-ui";
import { ConfirmDialog, PayDialog } from "@/components/buying/buying-dialogs";
import type { Bill, Supplier } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Show = "open" | "late" | "paid" | "all";

export default function BillsPage() {
  const { me } = useBuyingMe();
  const [rows, setRows] = useState<Bill[] | null>(null);
  const [show, setShow] = useState<Show>("open");
  const [search, setSearch] = useState("");
  const [paying, setPaying] = useState<Supplier | null>(null);
  const [voiding, setVoiding] = useState<Bill | null>(null);

  const load = useCallback(() => {
    Buying.bills()
      .then(setRows)
      .catch((e) => toast.error(friendlyError(e, "Couldn't load bills.")));
  }, []);
  useEffect(load, [load]);

  const list = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (rows ?? []).filter((b) => {
      if (show === "open" && !(b.open > 0)) return false;
      if (show === "late" && !(b.open > 0 && b.late_days > 0)) return false;
      if (show === "paid" && (b.open > 0 || b.is_void)) return false;
      return !t || `${b.code} ${b.supplier_name ?? ""} ${b.supplier_invoice_no ?? ""}`.toLowerCase().includes(t);
    });
  }, [rows, show, search]);

  const open = (rows ?? []).reduce((a, b) => a + b.open, 0);
  const late = (rows ?? []).reduce((a, b) => a + (b.late_days > 0 ? b.open : 0), 0);

  async function pay(b: Bill) {
    try {
      const d: { supplier: Supplier; balance: { owes: number } } = await Buying.supplier(b.supplier_id);
      setPaying({ ...d.supplier, owes: d.balance.owes });
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <BackToBuying />
      <PageHeader
        title="Bills"
        description="Supplier bills. The oldest bill is paid first."
        action={<SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search supplier or bill number" wrapperClassName="sm:w-64" />}
      />
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
        <StoreStat label="Still to pay" value={rows ? formatETB(open) : "…"} icon={WalletIcon} tone={tones.sun} />
        <StoreStat label="Late" value={rows ? formatETB(late) : "…"} icon={AlertTriangleIcon} tone={late > 0 ? tones.rose : tones.sea} />
      </div>
      <Segmented<Show>
        aria-label="Which bills"
        value={show}
        onChange={setShow}
        options={[
          { value: "open", label: "To pay" },
          { value: "late", label: "Late" },
          { value: "paid", label: "Paid" },
          { value: "all", label: "All" },
        ]}
      />
      {rows === null ? (
        <LoadingCards />
      ) : list.length === 0 ? (
        <EmptyCard icon={ReceiptTextIcon} tone={tones.sun} title={show === "late" ? "No late bills. Well done!" : "No bills here."} text="Write a bill from a buy order after the goods came in." />
      ) : (
        <ul className="space-y-3">
          {list.map((b) => {
            const diff = b.expected_total == null ? 0 : Math.round((b.total - b.expected_total) * 100) / 100;
            return (
              <li key={b.id} className={cn("flex flex-col gap-3 rounded-card bg-card p-5 shadow-soft sm:flex-row sm:items-center", b.is_void && "opacity-60")}>
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <Letter text={b.supplier_name ?? "?"} tone={toneOf(b.supplier_id)} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {b.supplier_name} <span className="font-normal text-muted-foreground">· {b.code}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {dayText(b.invoice_date)}
                      {b.supplier_invoice_no ? ` · their no. ${b.supplier_invoice_no}` : ""}
                      {b.order_code && (
                        <>
                          {" · "}
                          <Link href={`/dashboard/buying/orders/${b.order_id}`} className="font-semibold text-primary hover:underline">
                            {b.order_code}
                          </Link>
                        </>
                      )}
                    </p>
                    {Math.abs(diff) >= 0.01 && !b.is_void && (
                      <p className="text-xs font-medium text-destructive">{diff > 0 ? t("{amount} more than the goods that came in", { amount: formatETB(diff) }) : t("{amount} less than the goods that came in", { amount: formatETB(-diff) })}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  {b.is_void ? (
                    <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">Cancelled</span>
                  ) : b.open > 0 ? (
                    <div className="text-right">
                      <p className={cn("text-xs font-semibold", b.late_days > 0 ? "text-destructive" : tones.sun.ink)}>
                        {b.late_days > 0 ? `${b.late_days} days late` : b.due_date ? `Pay by ${dayText(b.due_date)}` : "To pay"}
                      </p>
                      <p className="text-xl font-semibold tabular-nums">{formatETB(b.open)}</p>
                      {b.paid > 0 && <p className="text-xs text-muted-foreground">of {formatETB(b.total)}</p>}
                    </div>
                  ) : (
                    <div className="text-right">
                      <p className={cn("text-xs font-semibold", tones.mint.ink)}>Paid</p>
                      <p className="text-xl font-semibold tabular-nums">{formatETB(b.total)}</p>
                    </div>
                  )}
                  <div className="flex flex-col gap-1.5">
                    {me?.abilities.pay && b.open > 0 && <Button onClick={() => pay(b)}>Pay</Button>}
                    {me?.abilities.buy && !b.is_void && b.paid === 0 && (
                      <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setVoiding(b)}>
                        Cancel bill
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <PayDialog
        open={paying !== null}
        suppliers={paying ? [paying] : []}
        startWith={paying}
        onClose={() => setPaying(null)}
        onDone={() => {
          setPaying(null);
          load();
        }}
      />
      <ConfirmDialog
        open={voiding !== null}
        title={`Cancel ${voiding?.code ?? ""}?`}
        text="Only when it was written by mistake. It stays in the history."
        confirm="Cancel bill"
        danger
        noteLabel="Why?"
        noteRequired
        onClose={() => setVoiding(null)}
        onConfirm={async (note) => {
          if (!voiding) return;
          await Buying.cancelBill(voiding.id, note);
          setVoiding(null);
          toast.success("Bill cancelled");
          load();
        }}
      />
    </div>
  );
}
