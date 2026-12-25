// Papers for requests and store lists in the normal print window, when the
// owner picked no till printer for them. Same content as the till's paper.
import { t, tr } from "@/lib/i18n";
import { paperAmount, type Paper } from "@/lib/shared/paper";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function paperHtml(paper: Paper): string {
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
