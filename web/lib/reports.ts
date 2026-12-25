import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { formatETB, humanize } from "./format";

export const normalizeStatus = (s: string) => String(s || "").trim().toLowerCase();

export const isVoidedOrderStatus = (s: string) => {
  const st = normalizeStatus(s);
  return ["deleted", "canceled", "cancelled", "void", "voided"].includes(st);
};

export const normalizeId = (v: any) => (v == null ? null : String(v));

export const getItemSubtotal = (it: any) => {
  const qty = parseFloat(it?.quantity || 0);
  const subtotal = parseFloat(it?.subtotal);
  if (Number.isFinite(subtotal)) return subtotal;
  const unitPrice = parseFloat(it?.unit_price);
  if (Number.isFinite(unitPrice) && qty > 0) return unitPrice * qty;
  const price = parseFloat(it?.price);
  if (Number.isFinite(price) && qty > 0) return price * qty;
  return 0;
};

export const makeGetItemDepartment = (menuItems: any[]) => {
  const menuMainCategoryById: { [key: number]: string } = {};
  menuItems.forEach((it) => {
    const id = it?.id != null ? it.id : null;
    if (id === "") return;
    const main = String(it?.main_category || "").trim().toLowerCase();
    if (!main) return;
    menuMainCategoryById[id as number] = main;
  });

  return (item: any) => {
    const menuId = item?.menu_item_id != null ? item.menu_item_id : null;
    const mapped =
      menuId !== null && menuId !== undefined && menuId !== ""
        ? String(menuMainCategoryById[menuId as number] || "").trim().toLowerCase()
        : "";
    return mapped;
  };
};

export const makeIsPaidOrder = (paidOrderIdSet: Set<string | null>) => {
  return (order: any) => {
    const oid = normalizeId(order?.id);
    if (oid && paidOrderIdSet.has(oid)) return true;
    const st = normalizeStatus(order?.status);
    const pst = normalizeStatus(order?.payment_status);
    return st === "paid" || st === "completed" || pst === "paid";
  };
};

// ---------------------------------------------------------------------------
// PDF export for the "Foods & Drinks Sold" items table.
// ---------------------------------------------------------------------------

export interface ItemsSoldPdfRow {
  unit: string;
  item: string;
  qtySold: number;
  revenue: number;
  /** In the store before these sales; null = not linked to the store. */
  was?: number | null;
  /** Left in the store after these sales; null = not linked to the store. */
  left?: number | null;
  /** Number from paid / unpaid orders (when the page counts unpaid too). */
  paidQty?: number;
  unpaidQty?: number;
}

export function exportItemsSoldPdf(
  rows: ItemsSoldPdfRow[],
  meta: {
    periodLabel: string;
    unitFilter: string;
    foodQty: number;
    softQty: number;
    totalRevenue: number;
    totalQty: number;
    paidOrders: number;
    unpaidOrders?: number;
    paidMoney?: number;
    unpaidMoney?: number;
  },
) {
  const doc = new jsPDF();
  const withUnpaid = meta.unpaidOrders != null;
  const section = meta.unitFilter === "all" ? "All sections" : humanize(meta.unitFilter);

  doc.setFontSize(16);
  doc.text("Food & drinks sold", 14, 16);

  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(
    `Dates: ${meta.periodLabel}   |   Section: ${section}   |   Made: ${new Date().toLocaleString("en-GB")}`,
    14,
    23,
  );

  doc.setTextColor(0);
  doc.setFontSize(10);
  doc.text(`Food sold: ${meta.foodQty.toLocaleString()}`, 14, 32);
  doc.text(`Drinks sold: ${meta.softQty.toLocaleString()}`, 70, 32);
  if (withUnpaid) {
    doc.text(
      `Orders: paid ${meta.paidOrders.toLocaleString()}, unpaid ${meta.unpaidOrders!.toLocaleString()}`,
      126,
      32,
    );
    doc.text(
      `Value: ${formatETB(meta.totalRevenue)}  (paid ${formatETB(meta.paidMoney ?? 0)}, unpaid ${formatETB(meta.unpaidMoney ?? 0)})`,
      14,
      38,
    );
  } else {
    doc.text(`Paid orders: ${meta.paidOrders.toLocaleString()}`, 126, 32);
    doc.text(`Money taken in: ${formatETB(meta.totalRevenue)}`, 14, 38);
  }

  const share = (v: number) =>
    meta.totalRevenue > 0 ? `${((v / meta.totalRevenue) * 100).toFixed(1)}%` : "-";
  const left = (r: ItemsSoldPdfRow) => (r.left == null ? "-" : r.left.toLocaleString());
  const was = (r: ItemsSoldPdfRow) => (r.was == null ? "-" : r.was.toLocaleString());

  if (withUnpaid) {
    const paidTotal = rows.reduce((s, r) => s + (r.paidQty ?? 0), 0);
    const unpaidTotal = rows.reduce((s, r) => s + (r.unpaidQty ?? 0), 0);
    autoTable(doc, {
      startY: 44,
      head: [["#", "Item", "Section", "Price each", "Was in store", "Sold", "Paid", "Unpaid", "Value", "Left"]],
      body: rows.map((r, i) => [
        String(i + 1),
        r.item,
        humanize(r.unit),
        r.qtySold > 0 ? formatETB(r.revenue / r.qtySold) : "-",
        was(r),
        r.qtySold.toLocaleString(),
        (r.paidQty ?? 0).toLocaleString(),
        (r.unpaidQty ?? 0).toLocaleString(),
        formatETB(r.revenue),
        left(r),
      ]),
      foot: [[
        "",
        "Total",
        "",
        "",
        "",
        meta.totalQty.toLocaleString(),
        paidTotal.toLocaleString(),
        unpaidTotal.toLocaleString(),
        formatETB(meta.totalRevenue),
        "",
      ]],
      showFoot: "lastPage",
      styles: { fontSize: 9 },
      headStyles: { fillColor: [11, 114, 208] },
      footStyles: { fillColor: [235, 243, 251], textColor: 0, fontStyle: "bold" },
      columnStyles: {
        0: { halign: "right" },
        3: { halign: "right" },
        4: { halign: "right" },
        5: { halign: "right" },
        6: { halign: "right" },
        7: { halign: "right" },
        8: { halign: "right" },
        9: { halign: "right" },
      },
    });
  } else {
    autoTable(doc, {
      startY: 44,
      head: [["#", "Item", "Section", "Price each", "Number sold", "Money taken in", "Share", "Left in store"]],
      body: rows.map((r, i) => [
        String(i + 1),
        r.item,
        humanize(r.unit),
        r.qtySold > 0 ? formatETB(r.revenue / r.qtySold) : "-",
        r.qtySold.toLocaleString(),
        formatETB(r.revenue),
        share(r.revenue),
        left(r),
      ]),
      foot: [["", "Total", "", "", meta.totalQty.toLocaleString(), formatETB(meta.totalRevenue), "100%", ""]],
      showFoot: "lastPage",
      styles: { fontSize: 9 },
      headStyles: { fillColor: [11, 114, 208] },
      footStyles: { fillColor: [235, 243, 251], textColor: 0, fontStyle: "bold" },
      columnStyles: {
        0: { halign: "right" },
        3: { halign: "right" },
        4: { halign: "right" },
        5: { halign: "right" },
        6: { halign: "right" },
        7: { halign: "right" },
      },
    });
  }

  const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const unitSlug = slugify(meta.unitFilter || "all") || "all";
  const periodSlug = slugify(meta.periodLabel) || "range";
  const todaySlug = new Date().toISOString().slice(0, 10);
  doc.save(`items-sold-${unitSlug}-${periodSlug}-${todaySlug}.pdf`);
}
