import { cn } from "@/lib/utils";
import type { StockItem } from "@/lib/inventory/stock";
import { amountParts, qtyText, unitWord } from "./store-theme";

type Units = Pick<StockItem, "unit" | "base_unit" | "pieces_per_unit">;

/** "5 bottles + 27 shots", with big numbers and small units. */
export function Amount({ qty, item, big }: { qty: number; item: Units; big?: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5 text-base font-bold">
      {amountParts(qty, item).map(([n, unit], i) => (
        <span key={unit} className="whitespace-nowrap">
          {i > 0 && <span className="mr-1.5">+</span>}
          <span className={cn("text-xl tabular-nums", big && "text-2xl leading-none")}>{qtyText(n)}</span>{" "}
          <span>{unitWord(n, unit)}</span>
        </span>
      ))}
    </span>
  );
}

/** One number of a row: what it is, then the amount. */
export function AmountCell({ label, qty, item, cls, big }: { label: string; qty: number; item: Units; cls: string; big?: boolean }) {
  return (
    <div className={cn("min-w-0 rounded-xl px-3 py-2", cls)}>
      <p className="text-sm font-bold">{label}</p>
      <Amount qty={qty} item={item} big={big} />
    </div>
  );
}
