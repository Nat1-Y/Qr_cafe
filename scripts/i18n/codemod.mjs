#!/usr/bin/env node
// One-time helper: rewrites sentences that mix English text with values into
// a single t("… {name} …", { name }) call, so the Amharic word list can put the
// values where Amharic wants them. Plain text needs no change (the JSX runtime
// translates it). Uses the type checker: a value must be text or a number.
//
//   node scripts/i18n/codemod.mjs <web|app> [--write] [files or folders…]
//
// Without --write it only prints what it would do.
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../..", import.meta.url));
const appName = process.argv[2];
const appDir = join(root, appName);
const ts = require(join(appDir, "node_modules/typescript"));
const write = process.argv.includes("--write");
const only = process.argv.slice(3).filter((a) => !a.startsWith("--")).map((p) => resolve(p));

const tsconfig = appName === "web" ? join(appDir, "tsconfig.json") : join(appDir, "tsconfig.app.json");
const cfg = ts.getParsedCommandLineOfConfigFile(tsconfig, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
const program = ts.createProgram({ rootNames: cfg.fileNames, options: { ...cfg.options, noEmit: true } });
const checker = program.getTypeChecker();

const IMPORT = appName === "web" ? "@/lib/i18n" : "@/i18n";
const TEXT_ATTRS = new Set(["placeholder", "title", "aria-label", "alt", "label", "description", "hint", "subtitle", "emptyMessage", "emptyText", "emptyTitle", "emptyDescription", "searchPlaceholder", "confirm", "confirmLabel", "confirmText", "ariaLabel", "helper", "helperText", "heading", "blurb", "caption", "tooltip", "note", "sub", "text", "message", "body", "actionLabel", "cancelLabel"]);
const SKIP_DIRS = ["/components/customer/", "/lib/customer/", "/lib/i18n/", "/i18n/", "/node_modules/", "/.next/", "/tests/", "/e2e/"];

const ENT = { apos: "'", quot: '"', amp: "&", nbsp: "\u00a0", middot: "·", rarr: "→", larr: "←", times: "×", mdash: "—", ndash: "–", hellip: "…", lt: "<", gt: ">", bull: "•", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", copy: "©", deg: "°", plusmn: "±", check: "✓" };
const decodeEntities = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);
const hasLetters = (s) => /[A-Za-z]{2}/.test(s);

function okValueType(expr) {
  const type = checker.getTypeAtLocation(expr);
  const parts = type.isUnion() ? type.types : [type];
  return parts.every((p) => {
    const f = p.flags;
    return !!(f & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BigIntLike | ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Any));
  });
}

const containsJsxOrText = (node) => {
  let found = false;
  const v = (n) => {
    if (found) return;
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) found = true;
    else if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && /[A-Za-z]/.test(n.text) && !ts.isBinaryExpression(n.parent)) found = true;
    else if ((ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) && /[A-Za-z]/.test(n.text)) found = true;
    else ts.forEachChild(n, v);
  };
  v(node);
  return found;
};

function holeName(expr, used) {
  let base;
  let e = expr;
  while (ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) e = e.expression;
  if (ts.isIdentifier(e)) base = e.text;
  else if (ts.isPropertyAccessExpression(e)) base = e.name.text === "length" && ts.isPropertyAccessExpression(e.expression) ? `${e.expression.name.text}Count` : e.name.text === "length" && ts.isIdentifier(e.expression) ? `${e.expression.text}Count` : e.name.text;
  else if (ts.isCallExpression(e)) {
    const c = e.expression;
    const fn = ts.isIdentifier(c) ? c.text : ts.isPropertyAccessExpression(c) ? c.name.text : "value";
    base = /^(format|fmt|money|birr|etb)/i.test(fn) ? "amount" : /date|time/i.test(fn) ? "date" : /count|length|size/i.test(fn) ? "count" : fn.replace(/^(get|to|format)/, "").replace(/^./, (m) => m.toLowerCase()) || "value";
  } else base = "value";
  base = base.replace(/[^A-Za-z0-9_]/g, "") || "value";
  if (/^\d/.test(base)) base = `v${base}`;
  let name = base;
  let i = 2;
  while (used.has(name) && used.get(name) !== expr.getText()) name = `${base}${i++}`;
  used.set(name, expr.getText());
  return name;
}

// JSX whitespace: lines are trimmed and joined by one space; blank lines go.
function jsxText(raw) {
  if (!raw.includes("\n")) return raw;
  const lines = raw.split(/\r?\n/);
  const out = [];
  lines.forEach((l, i) => {
    let s = l.replace(/\t/g, " ");
    if (i > 0) s = s.replace(/^\s+/, "");
    if (i < lines.length - 1) s = s.replace(/\s+$/, "");
    if (s) out.push(s);
  });
  return out.join(" ");
}

const report = { rewritten: 0, skipped: [] };

function buildCall(pieces) {
  // pieces: [{text}|{expr}]
  const used = new Map();
  let key = "";
  const vars = [];
  for (const p of pieces) {
    if ("text" in p) key += p.text.replace(/[{}]/g, "");
    else {
      const name = holeName(p.expr, used);
      key += `{${name}}`;
      const code = p.expr.getText();
      if (!vars.some((v) => v.name === name)) vars.push({ name, code });
    }
  }
  key = key.replace(/\s+/g, " ");
  const lead = /^\s*/.exec(key)[0];
  const tail = /\s*$/.exec(key)[0];
  key = key.trim();
  const varsCode = vars.length ? `, { ${vars.map((v) => (v.name === v.code ? v.name : `${v.name}: ${v.code}`)).join(", ")} }` : "";
  return { key, lead, tail, call: `t(${JSON.stringify(key)}${varsCode})` };
}

function templatePieces(tpl) {
  const pieces = [{ text: tpl.head.text }];
  for (const span of tpl.templateSpans) {
    if (containsJsxOrText(span.expression) || !okValueType(span.expression)) return null;
    pieces.push({ expr: span.expression }, { text: span.literal.text });
  }
  return pieces;
}

for (const sf of program.getSourceFiles()) {
  const file = sf.fileName.replace(/\\/g, "/");
  if (!file.startsWith(appDir.replace(/\\/g, "/")) || SKIP_DIRS.some((d) => file.includes(d)) || file.endsWith(".d.ts")) continue;
  if (only.length && !only.some((o) => file.toLowerCase().startsWith(o.replace(/\\/g, "/").toLowerCase()))) continue;
  const text = sf.getFullText();
  if (text.includes("@/lib/customer/i18n")) continue; // guest screens have their own t()
  // Server components (app/ files without "use client") can't use the cookie language here.
  if (appName === "web" && file.includes("/web/app/") && !/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(text)) continue;
  const edits = [];

  const visit = (node) => {
    // A: element children mixing text and values
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const kids = node.children;
      const hasElem = kids.some((k) => ts.isJsxElement(k) || ts.isJsxSelfClosingElement(k) || ts.isJsxFragment(k));
      const exprs = kids.filter((k) => ts.isJsxExpression(k) && k.expression);
      const textual = kids.some((k) => ts.isJsxText(k) && hasLetters(k.text)) || exprs.some((k) => ts.isTemplateExpression(k.expression) && hasLetters(k.expression.getText()));
      if (!hasElem && textual && exprs.length > 0) {
        const pieces = [];
        let ok = true;
        for (const k of kids) {
          if (ts.isJsxText(k)) pieces.push({ text: decodeEntities(jsxText(k.text)) });
          else if (ts.isJsxExpression(k)) {
            const e = k.expression;
            if (!e) continue; // {/* comment */}
            if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) pieces.push({ text: e.text });
            else if (ts.isTemplateExpression(e)) {
              const tp = templatePieces(e);
              if (!tp) ok = false;
              else pieces.push(...tp);
            } else if (containsJsxOrText(e) || !okValueType(e)) ok = false;
            else pieces.push({ expr: e });
          }
        }
        if (ok) {
          const b = buildCall(pieces);
          if (hasLetters(b.key)) {
            const start = kids[0].getStart(sf, false) - (ts.isJsxText(kids[0]) ? 0 : 0);
            const first = kids[0];
            const last = kids[kids.length - 1];
            const from = ts.isJsxText(first) ? first.pos : first.getStart(sf);
            const to = last.end;
            const lead = b.lead && !b.lead.includes("\n") ? `{${JSON.stringify(b.lead)}}` : "";
            const tail = b.tail && !b.tail.includes("\n") ? `{${JSON.stringify(b.tail)}}` : "";
            edits.push({ from, to, code: `${lead}{${b.call}}${tail}`, key: b.key });
            void start;
            return; // children handled
          }
        } else if (textual) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          report.skipped.push(`${relative(root, file)}:${line + 1}`);
        }
      }
    }
    // B: template literal in a text attribute, or as a JSX child on its own
    if (ts.isTemplateExpression(node) && node.parent && ts.isJsxExpression(node.parent)) {
      const holder = node.parent.parent;
      const isAttr = holder && ts.isJsxAttribute(holder) && TEXT_ATTRS.has(holder.name.getText());
      if (isAttr && hasLetters(node.getText())) {
        const tp = templatePieces(node);
        if (tp) {
          const b = buildCall(tp);
          if (hasLetters(b.key)) edits.push({ from: node.getStart(sf), to: node.end, code: b.lead || b.tail ? `\`${b.lead}\${${b.call}}${b.tail}\`` : b.call, key: b.key });
          return;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!edits.length) continue;

  let out = text;
  for (const e of edits.sort((a, b) => b.from - a.from)) out = out.slice(0, e.from) + e.code + out.slice(e.to);
  // import { t }
  const hasT = /\bimport\s*\{[^}]*\bt\b[^}]*\}\s*from\s*["']@\/(lib\/)?i18n["']/.test(out);
  const clash = new RegExp(`(const|let|var|function)\\s+t\\b|[(,]\\s*t\\s*[,)=]|\\bt\\s*=>`).test(text);
  if (clash) {
    report.skipped.push(`${relative(root, file)}: has its own "t", not changed`);
    continue;
  }
  if (!hasT) {
    const m = /^(\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["'];?\s*\n)?/.exec(out);
    const at = m ? m[0].length : 0;
    out = out.slice(0, at) + `import { t } from "${IMPORT}";\n` + out.slice(at);
  }
  report.rewritten += edits.length;
  if (write) writeFileSync(sf.fileName, out);
  else for (const e of edits) console.log(`${relative(root, file)}  ${e.code}`);
}

console.log(`\n${report.rewritten} places ${write ? "rewritten" : "to rewrite"}; ${report.skipped.length} left for hand work:`);
for (const s of report.skipped) console.log("  " + s);
