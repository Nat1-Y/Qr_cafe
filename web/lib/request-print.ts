// Papers for requests and store lists in the normal print window, when the
// owner picked no till printer for them. Same content as the till's paper.
import { t, tr } from "@/lib/i18n";
import { paperAmount, type Paper, type SoldReport } from "@/lib/shared/paper";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const num = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const birr = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Items sold: one small table per section, like the cashier's paper. Fits a receipt printer and A4. */
function soldHtml(sold: SoldReport, time: string): string {
  const row = (name: string, qty: number, money: number) =>
    `<tr><td>${esc(name)}</td><td class="n">${num(qty)}</td><td class="n">${birr(money)}</td></tr>`;
  const head = `<tr><th>${esc(t("Item"))}</th><th class="n">${esc(t("How many"))}</th><th class="n">${esc(t("Birr"))}</th></tr>`;
  const sections = sold.sections
    .map(
      (s) =>
        `<h2>${esc(s.section)}</h2><table><thead>${head}</thead><tbody>${s.rows.map((r) => row(r.item, r.qty, r.money)).join("")}</tbody>
<tbody class="total">${row(t("Total"), s.qty, s.money)}</tbody></table>`,
    )
    .join("");
  const all = sold.sections.length > 1 ? `<table class="all"><tbody class="total">${row(t("All total"), sold.qty, sold.money)}</tbody></table>` : "";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(t("Items sold"))}</title>
<style>
  @page{margin:4mm}
  body{font-family:system-ui,-apple-system,"Segoe UI","Noto Sans Ethiopic",sans-serif;color:#000;margin:0;max-width:640px}
  h1{font-size:20px;margin:0;text-align:center} h2{font-size:16px;margin:14px 0 2px;break-after:avoid}
  p{margin:3px 0;font-size:13px} .c{text-align:center}
  table{width:100%;border-collapse:collapse} tr{break-inside:avoid}
  th{font-size:11px;text-align:left;border-bottom:1px solid #000;padding:2px 0}
  td{font-size:13px;padding:4px 0;vertical-align:top;overflow-wrap:anywhere}
  .n{text-align:right;white-space:nowrap;padding-left:8px}
  .total td{font-weight:800;border-top:1px solid #000}
  .all{margin-top:14px} .foot{border-top:1px dashed #000;margin-top:12px;padding-top:6px}
</style></head><body>
<h1>${esc(t("Items sold"))}</h1><p class="c"><b>${esc(sold.period)}</b></p><p class="c">${esc(sold.filter)}</p>
${sections}${all}
<div class="foot"><p>${esc(t("Paid orders"))}: ${num(sold.orders)}</p><p>${esc(t("Printed"))}: ${esc(when(time))}</p></div>
</body></html>`;
}

export function paperHtml(paper: Paper): string {
  if (paper.sold) return soldHtml(paper.sold, paper.time);
  const one = paper.parts.length === 1 && paper.parts[0].number != null;
  const heading = one ? `${tr(paper.title)} #${paper.parts[0].number}` : tr(paper.title);
  const parts = paper.parts
    .map((p) => {
      const title = !one && p.number != null ? `<h2>${esc(`${tr(p.title ?? "")} #${p.number}`)}</h2>` : "";
      const time = !one && p.time ? `<p class="sub">${esc(when(p.time))}</p>` : "";
      const info = p.info.map((i) => `<p><span>${esc(tr(i.label))}:</span> <b>${esc(tr(i.value))}</b></p>`).join("");
      const rows = p.items
        .map((i) => {
          const asked = i.asked != null ? `<small>${esc(t("Asked for {amount}", { amount: paperAmount(i.asked, i, tr) }))}</small>` : "";
          return `<tr><td>${esc(i.name)}${asked}</td><td class="n">${esc(paperAmount(i.quantity, i, tr))}</td></tr>`;
        })
        .join("");
      const note = p.note ? `<p class="note">${esc(tr("Note"))}: ${esc(tr(p.note))}</p>` : "";
      return `<section>${title}${time}${info}${rows ? `<table>${rows}</table>` : ""}${note}</section>`;
    })
    .join("");
  const sign = (paper.sign ?? []).map((s) => `<p class="sign">${esc(tr(s))}: <i></i></p>`).join("");

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(heading)}</title>
<style>
  body{font-family:system-ui,-apple-system,"Segoe UI","Noto Sans Ethiopic",sans-serif;color:#000;margin:0;padding:12px;max-width:640px}
  h1{font-size:24px;margin:0} h2{font-size:18px;margin:0 0 2px}
  p{margin:4px 0;font-size:15px} .sub{font-size:13px}
  section{border-top:2px solid #000;margin-top:12px;padding-top:10px;break-inside:auto}
  table{width:100%;border-collapse:collapse;margin-top:8px} tr{break-inside:avoid}
  td{padding:7px 0;border-bottom:1px solid #bbb;font-size:${one ? 19 : 15}px;font-weight:${one ? 700 : 500};vertical-align:top}
  .n{text-align:right;white-space:nowrap;padding-left:12px;font-weight:700}
  small{display:block;font-size:12px;font-weight:400}
  .note{margin-top:10px;font-weight:700}
  .sign{display:flex;align-items:flex-end;gap:8px;margin-top:28px} .sign i{flex:1;border-bottom:1px solid #000}
</style></head><body>
<h1>${esc(heading)}</h1><p class="sub">${esc(when((one && paper.parts[0].time) || paper.time))}</p>
${parts}${sign}
</body></html>`;
}

/** Opens the print window. A hidden frame, because phones block pop-ups here. */
export function printPaper(paper: Paper) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0";
  frame.onload = () => {
    const w = frame.contentWindow;
    if (!w) return;
    // Phones go on before the paper is out, so the frame stays a while.
    setTimeout(() => frame.remove(), 5 * 60_000);
    w.focus();
    w.print();
  };
  frame.srcdoc = paperHtml(paper);
  document.body.appendChild(frame);
}
