#!/usr/bin/env node
// Copies the files in shared/ into each app (see the header of each shared file).
//   node scripts/sync-shared.mjs          write the copies
//   node scripts/sync-shared.mjs --check  only check; exit 1 if a copy is out of date (CI)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const COPIES = {
  "shared/ordering/order-line.ts": [
    "backend/src/common/ordering/order-line.ts",
    "web/lib/ordering/order-line.ts",
    "app/src/lib/ordering/order-line.ts",
  ],
  "shared/format/labels.ts": [
    "backend/src/common/format/labels.ts",
    "web/lib/shared/labels.ts",
    "app/src/lib/shared/labels.ts",
  ],
  // What each staff role may see and do (Roles page and the server checks).
  "shared/permissions/role-rules.ts": [
    "backend/src/common/permissions/role-rules.ts",
    "web/lib/shared/role-rules.ts",
  ],
  // Section payments, and what was sold (cashier's and owner's Items sold paper).
  "shared/ordering/sections.ts": ["web/lib/shared/sections.ts", "app/src/lib/sections.ts"],
  "shared/reports/items-sold.ts": ["web/lib/shared/items-sold.ts", "app/src/lib/items-sold.ts"],
  // Printed papers for store requests (server makes them, till and web print them).
  "shared/print/paper.ts": [
    "backend/src/common/print/paper.ts",
    "web/lib/shared/paper.ts",
    "app/src/lib/shared/paper.ts",
  ],
  "shared/i18n/engine.ts": [
    "backend/src/common/i18n/engine.ts",
    "web/lib/shared/i18n-engine.ts",
    "app/src/lib/shared/i18n-engine.ts",
  ],
};

// The Amharic word lists: one copy for the web app, one for the till app.
// Each app keeps its own am/index.ts that lists them (plus any extra lists).
import { readdirSync } from "node:fs";
for (const f of readdirSync(join(root, "shared/i18n/am"))) {
  if (!f.endsWith(".ts")) continue;
  COPIES[`shared/i18n/am/${f}`] = [`web/lib/i18n/am/${f}`, `app/src/i18n/am/${f}`];
}

// The server writes the phone alerts itself, so it needs that one list too.
COPIES["shared/i18n/am/alerts.ts"].push("backend/src/common/i18n/alerts-am.ts");

// The React side of the language switch, the same in both apps.
for (const f of ["translate-props.ts", "jsx-runtime.ts", "jsx-dev-runtime.ts"]) {
  COPIES[`shared/i18n/react/${f}`] = [`web/lib/i18n/jsx/${f}`, `app/src/i18n/jsx/${f}`];
}
COPIES["shared/i18n/react/dates.ts"] = ["web/lib/i18n/dates.ts", "app/src/i18n/dates.ts"];

const banner = (src) =>
  `// GENERATED FILE — do not edit. Edit ${src} and run \`node scripts/sync-shared.mjs\`.\n`;

const check = process.argv.includes("--check");
let stale = [];

for (const [src, targets] of Object.entries(COPIES)) {
  const wanted = banner(src) + readFileSync(join(root, src), "utf8").replace(/\r\n/g, "\n");
  for (const t of targets) {
    const p = join(root, t);
    const have = existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n") : null;
    if (have === wanted) continue;
    if (check) {
      stale.push(t);
    } else {
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, wanted);
      console.log(`updated ${t}`);
    }
  }
}

if (check && stale.length) {
  console.error("These copies differ from shared/ — run `node scripts/sync-shared.mjs`:");
  for (const t of stale) console.error("  " + t);
  process.exit(1);
}
if (check) console.log("shared/ copies are up to date.");
