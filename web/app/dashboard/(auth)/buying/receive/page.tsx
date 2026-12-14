"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import { ArrowRightIcon, CalendarIcon, PackageCheckIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { tones } from "@/components/layout/sidebar/nav-data";
import { ORDER_STATUS, toneOf } from "@/components/buying/buying-theme";
import { BackToBuying, EmptyCard, Letter, LoadingCards, StatusPill, dayText, plural, qtyText, todayStr } from "@/components/buying/buying-ui";
import { ReceiveDialog } from "@/components/buying/buying-dialogs";
import type { OrderRow } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

export default function ReceivePage() {
  const [rows, setRows] = useState<OrderRow[] | null>(null);
  const [open, setOpen] = useState<OrderRow | null>(null);

  const load = useCallback(() => {
    Buying.toReceive()
      .then(setRows)
      .catch((e) => toast.error(friendlyError(e, "Couldn't load. Please try again.")));
  }, []);
  useEffect(load, [load]);

  const today = todayStr();

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <BackToBuying />
      <PageHeader title="Goods in" description="When goods arrive, open the order and count what came." />
      {rows === null ? (
        <LoadingCards />
      ) : rows.length === 0 ? (
        <EmptyCard icon={PackageCheckIcon} title="No goods are on the way." text="Approved buy orders show here until everything has come." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map((o) => {
            const left = (o.items ?? []).filter((l) => l.still_to_come > 0);
            const late = o.expected_date && o.expected_date < today;
            return (
              <article key={o.id} className="flex flex-col overflow-hidden rounded-card bg-card shadow-soft">
                <header className={cn("flex items-center gap-3 p-5", toneOf(o.supplier_id).tile)}>
                  <Letter text={o.supplier_name ?? "?"} tone={toneOf(o.supplier_id)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-semibold">{o.supplier_name}</p>
                    <p className="text-xs text-muted-foreground">{o.code}</p>
                  </div>
                  <StatusPill look={ORDER_STATUS[o.status]} />
                </header>
                <div className="flex flex-1 flex-col gap-3 p-5">
                  {o.expected_date && (
                    <p className={cn("inline-flex items-center gap-1.5 text-sm font-medium", late ? "text-destructive" : "text-muted-foreground")}>
                      <CalendarIcon className="size-4" /> {late ? "Was due" : "Comes"} {dayText(o.expected_date)}
                    </p>
                  )}
                  <ul className="space-y-1.5">
                    {left.slice(0, 5).map((l) => (
                      <li key={l.id} className="flex justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2 text-sm">
                        <span className="truncate">{l.name}</span>
                        <b className="tabular-nums">
                          {qtyText(l.still_to_come)} {l.unit}
                        </b>
                      </li>
                    ))}
                    {left.length > 5 && <li className="text-sm text-muted-foreground">+{plural(left.length - 5, "more item")}</li>}
                  </ul>
                </div>
                <footer className="flex items-center gap-2 bg-muted/40 px-4 py-3">
                  <Button className={cn("h-11 flex-1 text-base text-white", tones.mint.bold)} onClick={() => setOpen(o)}>
                    <PackageCheckIcon /> Goods came in
                  </Button>
                  <Button variant="ghost" asChild>
                    <Link href={`/dashboard/buying/orders/${o.id}`}>
                      Open <ArrowRightIcon />
                    </Link>
                  </Button>
                </footer>
              </article>
            );
          })}
        </div>
      )}
      <ReceiveDialog
        open={open !== null}
        order={open ? { id: open.id, code: open.code, supplier_name: open.supplier_name, location_id: open.location_id, items: open.items ?? [] } : null}
        onClose={() => setOpen(null)}
        onDone={() => {
          setOpen(null);
          load();
        }}
      />
    </div>
  );
}
