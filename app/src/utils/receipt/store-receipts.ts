/**
 * What goes on the Store slips (stock list and item moves), kept apart from
 * the printers so it can be tested without a printer.
 */
import { keptAt, qtyAt, type StockItemLike, type StorePlace } from "@/components/store/store-stock";
import { formatQty, formatQtyBothUnits } from "./format";

export type StockListRow = { name: string; amount: string; packs: string };

/** One row per item kept in the location, A to Z, same rule as the Store screen. */
export function stockListRows(place: StorePlace, items: StockItemLike[]): StockListRow[] {
  return (items || [])
    .filter((item) => keptAt(item, place))
    .map((item) => {
      const qty = qtyAt(item, place.id);
      const perPack = Math.max(1, Number(item.pieces_per_unit) || 1);
      const small = item.base_unit || "pcs";
      const big = item.unit || "box";
      return {
        name: item.name || "Item",
        amount: `${formatQty(qty)} ${small}`,
        packs: perPack > 1 && big !== small ? `${formatQty(qty / perPack)} ${big}` : "—",
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type MoveLine = { inventory_item_id: string | number; quantity: number | string; item_name?: string | null };
export type MoveLike = {
  id?: string | number | null;
  from_location_id?: string | number | null;
  to_location_id?: string | number | null;
  from_location_name?: string | null;
  to_location_name?: string | null;
  items?: MoveLine[] | null;
};

export type MoveCopy = {
  title: string;
  balanceLabel: string;
  rows: { name: string; moved: string; balance: string }[];
};

/**
 * The two copies of a move slip: one for the place it left, one for the place
 * it went to. Balances are the amounts there now (the caller loads fresh stock).
 */
export function moveSlip(move: MoveLike, items: StockItemLike[], places: { id: string | number; name: string }[] = []) {
  const itemById = new Map((items || []).map((i) => [String(i.id), i]));
  const placeName = (id: unknown, given: string | null | undefined) =>
    given || places.find((p) => String(p.id) === String(id))?.name || "—";
  const from = placeName(move.from_location_id, move.from_location_name);
  const to = placeName(move.to_location_id, move.to_location_name);
  const lines = Array.isArray(move.items) ? move.items : [];

  const copy = (title: string, balanceLabel: string, placeId: unknown): MoveCopy => ({
    title,
    balanceLabel,
    rows: lines.map((line) => {
      const item = itemById.get(String(line.inventory_item_id));
      const left = item && placeId != null ? qtyAt(item, placeId as string) : 0;
      return {
        name: item?.name || line.item_name || "Item",
        moved: formatQtyBothUnits(Number(line.quantity) || 0, item),
        balance: formatQtyBothUnits(left, item),
      };
    }),
  });

  return {
    from,
    to,
    copies: [
      copy(`Copy for ${from}`, "Left here", move.from_location_id),
      copy(`Copy for ${to}`, "Now here", move.to_location_id),
    ],
  };
}
