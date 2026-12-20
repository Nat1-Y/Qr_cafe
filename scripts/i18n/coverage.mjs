#!/usr/bin/env node
// Lists English text in the code that has no Amharic yet.
//   node scripts/i18n/coverage.mjs web   (or: app)
// Loads the real engine and word lists, so {hole} patterns count too.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../..", import.meta.url));
const which = process.argv[2] ?? "web";
const ts = require(join(root, "web/node_modules/typescript"));

const CFG = {
  web: { dirs: ["web/app", "web/components", "web/lib", "web/hooks"], dict: "web/lib/i18n/am", skip: /web\/(components\/customer|lib\/customer|lib\/i18n)\// },
  app: { dirs: ["app/src"], dict: "app/src/i18n/am", skip: /app\/src\/i18n\// },
};
const cfg = CFG[which];

// 1. Compile engine + word lists to plain JS in a temp folder.
const out = join(tmpdir(), `qr-i18n-${which}`);
mkdirSync(out, { recursive: true });
const compile = (src, dest) => {
  const js = ts.transpileModule(readFileSync(src, "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, js.replace(/from "\.\/([^"]+)"/g, 'from "./$1.mjs"').replace(/import type[^;]+;/g, ""));
};
compile(join(root, "shared/i18n/engine.ts"), join(out, "engine.mjs"));
const dictDir = join(root, cfg.dict);
for (const f of readdirSync(dictDir)) if (f.endsWith(".ts")) compile(join(dictDir, f), join(out, "dict", f.replace(/\.ts$/, ".mjs")));
const { createI18n } = await import(pathToFileURL(join(out, "engine.mjs")).href);
const { amharic } = await import(pathToFileURL(join(out, "dict", "index.mjs")).href);
const i18n = createI18n(amharic);
i18n.setLang("am");

// 2. Scan the code.
const scanOut = join(out, "scan.json");
execFileSync(process.execPath, [join(root, "scripts/i18n/scan.mjs"), ...cfg.dirs, "--json", scanOut], { stdio: "ignore" });
const entries = JSON.parse(readFileSync(scanOut, "utf8"));

const NOISE = /^(call:(cn|can|useState|window\.|JSON\.|XLSX|String|set$|go$|look|row|.*addEventListener|.*removeEventListener|.*get$|.*getItem|.*setItem|.*removeItem|localStorage|api|fetch|router|.*push|.*replace|.*includes|.*startsWith|.*endsWith|.*split|.*join|.*toLocale|.*padStart|Number|parseInt|.*querySelector|.*has$|.*delete$|apiFetch|console\..*|.*\.log|.*\.warn|.*\.error$|.*Error$|invoke|.*execute|.*select|.*query|db\..*|sql|.*prepare|.*run|.*all)|prop:(key|method|id|kind|resource|tone|type|variant|color|status|halign|month|day|year|paid|area|icon|href|path|to|field|value|format|weekday|hour|minute|currency|align|unit|accessorKey|dataKey|queryKey|role|permission)|case|other:(ElementAccess|LiteralType|BinaryExpression|PropertyAccess))/;
const missing = new Map();
for (const e of entries) {
  if (cfg.skip.test(e.file)) continue;
  const kind = e.kind.replace(/^tmpl /, "").replace(/^tmpl:/, "");
  if (NOISE.test(kind)) continue;
  let text = e.text;
  if (e.kind.startsWith("tmpl")) text = text.replace(/\$\{[^}]*\}/g, "7");
  text = text.replace(/\s+/g, " ").trim();
  if (!/[A-Za-z]{2}/.test(text)) continue;
  if (/^[a-z_]+$/.test(text) && e.kind !== "jsxText") continue;
  if (/^(var\(|color-mix|calc\(|max\(|linear-gradient|radial-gradient|inset |0 \d|\(min-width|[a-z-]+\/[a-z+-]+$)/.test(text)) continue;
  if (i18n.tr(text) !== text || /[ሀ-፿]/.test(text)) continue;
  if (!missing.has(text)) missing.set(text, `${e.file}:${e.line} ${e.kind}`);
}
for (const [text, where] of missing) console.log(JSON.stringify(text), " ", where);
console.error(`\n${missing.size} texts have no Amharic yet (dictionary: ${i18n.size()} entries).`);
