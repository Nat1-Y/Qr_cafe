#!/usr/bin/env node
// Finds English text in the source that people may see on screen, and says
// where it sits (JSX text, which prop, which call). Used to plan and check the
// Amharic work.
//   node scripts/i18n/scan.mjs <dir> [--json out.json]
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(fileURLToPath(new URL("../..", import.meta.url)));
const ts = require(join(root, "web/node_modules/typescript"));

const dirs = process.argv.slice(2).filter((a) => !a.startsWith("--") && !a.endsWith(".json"));
const jsonOut = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;

function walk(d, out = []) {
  for (const n of readdirSync(d)) {
    if (n === "node_modules" || n === ".next" || n === "dist" || n.startsWith(".")) continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|mts)$/.test(n) && !/\.(test|spec)\.tsx?$/.test(n) && !n.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

const ENT = { apos: "'", quot: '"', amp: "&", nbsp: "\u00a0", middot: "·", rarr: "→", larr: "←", times: "×", mdash: "—", ndash: "–", hellip: "…", lt: "<", gt: ">", bull: "•", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", copy: "©", deg: "°", plusmn: "±", check: "✓" };
export const decodeEntities = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);
export const looksLikeText = (s) => {
  const v = s.trim();
  if (!/[A-Za-z]{2}/.test(v)) return false;
  if (/^(https?:|\/|#|\.|@|data:|mailto:|tel:)/.test(v)) return false;
  if (/^[a-z0-9_.:\-\/\[\]#=]+$/.test(v) && !/^[a-z]+$/.test(v)) return false; // ids, keys, css bits
  if (/^[a-z][a-zA-Z0-9]*$/.test(v) && /[A-Z]/.test(v)) return false; // camelCase
  if (/^[A-Z0-9_]+$/.test(v) && v.includes("_")) return false; // CONSTANT_CASE
  if (/\b(flex|grid|px-|py-|text-|bg-|rounded|border|h-\d|w-\d|gap-|items-|justify-)/.test(v)) return false;
  return true;
};

const entries = [];
const add = (file, node, sf, kind, text) => {
  const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  entries.push({ file: relative(root, file).replace(/\\/g, "/"), line: line + 1, kind, text });
};

function calleeName(expr) {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return `${calleeName(expr.expression)}.${expr.name.text}`;
  return "?";
}

function contextOf(node) {
  let p = node.parent;
  if (p && (ts.isParenthesizedExpression(p) || ts.isAsExpression(p))) p = p.parent;
  if (!p) return "other";
  if (ts.isJsxExpression(p)) {
    const pp = p.parent;
    if (pp && ts.isJsxAttribute(pp)) return `attr:${pp.name.getText()}`;
    return "jsxExpr";
  }
  if (ts.isJsxAttribute(p)) return `attr:${p.name.getText()}`;
  if (ts.isPropertyAssignment(p) && p.initializer === node) return `prop:${p.name.getText()}`;
  if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
    const name = ts.isNewExpression(p) ? `new ${calleeName(p.expression)}` : calleeName(p.expression);
    return `call:${name}`;
  }
  if (ts.isConditionalExpression(p) || ts.isBinaryExpression(p)) return contextOf(p).replace(/^/, "");
  if (ts.isReturnStatement(p)) return "return";
  if (ts.isVariableDeclaration(p)) return "var";
  if (ts.isArrayLiteralExpression(p)) return "array";
  if (ts.isCaseClause(p) || ts.isSwitchStatement(p)) return "case";
  if (ts.isTemplateSpan(p)) return "tmplspan";
  return `other:${ts.SyntaxKind[p.kind]}`;
}

const SKIP_ATTR = new Set(["className", "href", "src", "type", "variant", "size", "id", "name", "key", "role", "side", "align", "autoComplete", "inputMode", "method", "target", "rel", "htmlFor", "value", "defaultValue", "as", "mode", "pattern", "accept", "dir", "lang", "orientation", "position", "fill", "stroke", "viewBox", "d", "xmlns", "strokeWidth", "strokeLinecap", "strokeLinejoin", "fillRule", "clipRule", "tone", "color", "icon", "weight", "layout", "sizes", "loading", "decoding", "enterKeyHint", "autoCapitalize", "form", "data-slot", "data-testid", "aria-hidden", "aria-live", "aria-current", "aria-controls", "aria-haspopup", "aria-expanded", "aria-describedby", "aria-labelledby", "step", "min", "max", "capture", "transform", "textAnchor", "dominantBaseline", "fontFamily", "fontSize", "fontWeight", "gradientUnits", "offset", "stopColor", "dataKey", "stackId", "nameKey", "scope", "rows", "cols", "wrap", "spellCheck", "translate", "draggable", "tabIndex", "hidden", "variantName", "sideOffset", "collisionPadding", "asChild", "kind", "status", "accent", "path", "to", "field", "storageKey", "queryKey", "endpoint", "resource", "permission", "area", "format", "currency"]);

for (const d of dirs) {
  for (const file of walk(join(root, d))) {
    const src = readFileSync(file, "utf8");
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node) => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
      if (ts.isJsxText(node)) {
        const v = decodeEntities(node.text).replace(/\s+/g, " ").trim();
        if (/[A-Za-z]{2}/.test(v)) add(file, node, sf, "jsxText", v);
      } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (looksLikeText(node.text)) {
          const ctx = contextOf(node);
          const attr = ctx.startsWith("attr:") ? ctx.slice(5) : null;
          if (!(attr && SKIP_ATTR.has(attr)) && !ctx.startsWith("other:ElementAccess") && !ctx.startsWith("other:LiteralType")) add(file, node, sf, ctx, node.text);
        }
      } else if (ts.isTemplateExpression(node)) {
        const raw = node.getText(sf).slice(1, -1);
        const literal = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" ");
        if (looksLikeText(literal) && /[A-Za-z]{2}.*\s|\s.*[A-Za-z]{2}/.test(literal)) add(file, node, sf, `tmpl:${contextOf(node)}`, raw);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
}

const byKind = {};
for (const e of entries) {
  const k = e.kind.replace(/^tmpl:/, "tmpl ").replace(/^(attr|prop|call):.*/, (m) => m);
  byKind[k] = (byKind[k] ?? 0) + 1;
}
const uniq = new Set(entries.map((e) => e.text));
console.log(`${entries.length} places, ${uniq.size} different texts`);
for (const [k, n] of Object.entries(byKind).sort((a, b) => b[1] - a[1]).slice(0, 80)) console.log(String(n).padStart(6), k);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(entries, null, 1));
