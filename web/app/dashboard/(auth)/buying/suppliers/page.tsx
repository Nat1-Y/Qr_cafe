"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import { AlertTriangleIcon, PhoneIcon, PlusIcon, TruckIcon, WalletIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { toneOf } from "@/components/buying/buying-theme";
import { BackToBuying, EmptyCard, Letter, LoadingCards, dayText, useBuyingMe } from "@/components/buying/buying-ui";
import { PayDialog, SupplierDialog } from "@/components/buying/buying-dialogs";
import type { Supplier } from "@/components/buying/buying-types";
import { Buying } from "@/lib/resources";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Show = "owe" | "all" | "off";

export default function SuppliersPage() {
  const { me } = useBuyingMe();
  const [rows, setRows] = useState<Supplier[] | null>(null);
  const [show, setShow] = useState<Show>("all");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState<Supplier | null>(null);

  const load = useCallback(() => {
    Buying.suppliers()
      .then(setRows)
      .catch((e) => toast.error(friendlyError(e, "Couldn't load suppliers.")));
  }, []);
  useEffect(load, [load]);

  const list = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (rows ?? []).filter((s) => {
      if (show === "owe" && !((s.owes ?? 0) > 0)) return false;
      if (show === "off" ? s.is_active : !s.is_active) return false;
      return !t || `${s.name} ${s.phone ?? ""} ${s.what_they_sell ?? ""}`.toLowerCase().includes(t);
    });
  }, [rows, show, search]);

  const owed = (rows ?? []).reduce((a, s) => a + Math.max(0, s.owes ?? 0), 0);
  const late = (rows ?? []).reduce((a, s) => a + (s.late ?? 0), 0);

  return (
    <div className="mx-auto max-w-5xl space-y-6 pt-2">
      <BackToBuying />
      <PageHeader
        title="Suppliers & we owe"
        description="Who we buy from, and what we still have to pay."
        action={
          <>
            <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or what they sell" wrapperClassName="sm:w-64" />
            {me?.abilities.buy && (
              <Button onClick={() => setAdding(true)}>
                <PlusIcon /> Add supplier
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        <StoreStat label="We owe" value={rows ? formatETB(owed) : "…"} icon={WalletIcon} tone={tones.rose} />
        <StoreStat label="Late to pay" value={rows ? formatETB(late) : "…"} icon={AlertTriangleIcon} tone={late > 0 ? tones.peach : tones.sea} />
        <StoreStat label="Suppliers" value={rows ? rows.filter((s) => s.is_active).length : "…"} icon={TruckIcon} tone={tones.ocean} />
      </div>
      <Segmented<Show>
        aria-label="Which suppliers"
        value={show}
        onChange={setShow}
        options={[
          { value: "all", label: "All" },
          { value: "owe", label: "We owe them" },
          { value: "off", label: "Turned off" },
        ]}
      />
      {rows === null ? (
        <LoadingCards />
      ) : list.length === 0 ? (
        <EmptyCard
          icon={TruckIcon}
          tone={tones.ocean}
          title={rows.length === 0 ? "No suppliers yet." : "Nobody here."}
          text={rows.length === 0 ? "Add the shops and companies you buy from." : undefined}
          action={
            rows.length === 0 && me?.abilities.buy ? (
              <Button onClick={() => setAdding(true)}>
                <PlusIcon /> Add supplier
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {list.map((s) => {
            const owes = s.owes ?? 0;
            const tone = toneOf(s.id);
            return (
              <article key={s.id} className="flex flex-col overflow-hidden rounded-card bg-card shadow-soft">
                <Link href={`/dashboard/buying/suppliers/${s.id}`} className={cn("flex items-center gap-3 p-5 outline-none focus-visible:ring-4 focus-visible:ring-ring", tone.tile)}>
                  <Letter text={s.name} tone={tone} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-semibold">{s.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{s.what_they_sell || (s.credit_days ? `Pay in ${s.credit_days} days` : "Pay at once")}</p>
                  </div>
                  {(s.late ?? 0) > 0 && <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", tones.peach.bold, "text-white")}>Late</span>}
                </Link>
                <div className="flex flex-1 items-end justify-between gap-3 p-5">
                  <div>
                    {owes > 0 ? (
                      <>
                        <p className="text-xs font-semibold text-destructive">We owe</p>
                        <p className="text-2xl font-semibold text-destructive tabular-nums">{formatETB(owes)}</p>
                        <p className="text-xs text-muted-foreground">
                          {(s.late ?? 0) > 0 ? `${formatETB(s.late ?? 0)} is late` : s.next_due ? `Next: pay by ${dayText(s.next_due)}` : ""}
                        </p>
                      </>
                    ) : owes < 0 ? (
                      <p className={cn("text-sm font-semibold", tones.mint.ink)}>They owe us {formatETB(-owes)}</p>
                    ) : (
                      <p className={cn("text-sm font-semibold", tones.mint.ink)}>All paid</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {s.phone && (
                      <Button variant="ghost" size="icon" asChild title={`Call ${s.phone}`}>
                        <a href={`tel:${s.phone}`} aria-label={`Call ${s.name}`}>
                          <PhoneIcon />
                        </a>
                      </Button>
                    )}
                    {me?.abilities.pay && owes > 0 && <Button onClick={() => setPaying(s)}>Pay</Button>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <SupplierDialog
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={() => {
          setAdding(false);
          load();
        }}
      />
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
    </div>
  );
}
