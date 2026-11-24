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
};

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
