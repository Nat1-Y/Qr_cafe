import { formatETB } from "@/lib/format";
import { itemSubtotal, type QueueItem } from "@/lib/cashier/queue";

/** Receipt-style item lines: "qty × name" with the amount on the right. */
export function ItemLines({ items }: { items: QueueItem[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-sm">
      {items.map((it, i) => (
        <li key={it.id || i} className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-body">
            <span className="text-muted-foreground">{parseInt(String(it.quantity), 10) || 1} ×</span>{" "}
            {it.menu_item_name || it.name || "Item"}
          </span>
          <span className="shrink-0 text-muted-foreground">{formatETB(itemSubtotal(it))}</span>
        </li>
      ))}
    </ul>
  );
}
