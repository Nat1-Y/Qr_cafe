// Builds the app's own icon set in <out>/ (default: components/icons).
//
//   node scripts/gen-icons.mjs [outDir] [--scan dir ...]
//
// The drawings come from Phosphor Icons (MIT), in the soft two-tone cut:
// thin outlines with a faint wash of colour inside. Plain marks (a plus, an
// arrow, a tick) are thin lines only. Each icon becomes one small file that
// holds just the cuts we use, so a page downloads only the icons it shows.
//
// Screens import icons by the names they already used (PlusIcon, Trash2Icon…).
// To add one: put its name in MAP below (name → Phosphor icon), re-run this.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require("react-dom/server");

const args = process.argv.slice(2);
const scanAt = args.indexOf("--scan");
const scanDirs = scanAt >= 0 ? args.slice(scanAt + 1) : ["app", "components", "lib", "hooks"];
const outDir = (scanAt === 0 ? null : args[0]) ?? "components/icons";

// Name used in the code → Phosphor icon. "FooIcon" falls back to "Foo".
const MAP = {
  AlertCircle: "WarningCircle", AlertTriangle: "Warning", TriangleAlert: "Warning", Armchair: "Armchair",
  ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", ArrowUp: "ArrowUp",
  ArrowLeftRight: "ArrowsLeftRight", ArrowUpRight: "ArrowUpRight", AtSign: "At", Banknote: "Money",
  BarChart2: "ChartBar", BarChart3: "ChartBar", Beef: "CookingPot", Beer: "BeerStein", Bell: "Bell", BellRing: "BellRinging",
  Bike: "Moped", BookOpen: "BookOpen", Broom: "Broom", Boxes: "Package", Building2: "Buildings", CakeSlice: "Cake", Calculator: "Calculator",
  Calendar: "CalendarBlank", CalendarRange: "CalendarDots", Camera: "Camera", CheckCircle: "CheckCircle", CheckCircle2: "CheckCircle",
  CircleCheck: "CheckCircle", Check: "Check", ChefHat: "ChefHat", ChevronDown: "CaretDown", ChevronLeft: "CaretLeft",
  ChevronRight: "CaretRight", ChevronUp: "CaretUp", ChevronsUpDown: "CaretUpDown", Citrus: "OrangeSlice",
  ClipboardCheck: "ListChecks", ClipboardList: "ClipboardText", Clipboard: "Clipboard", Clock: "Clock", Coffee: "Coffee", Coins: "Coins",
  Contact: "AddressBook", Copy: "Copy", CreditCard: "CreditCard", Croissant: "Bread", CupSoda: "PintGlass", Database: "Database",
  Delete: "Backspace", DollarSign: "CurrencyCircleDollar", Download: "DownloadSimple", EggFried: "Egg", EllipsisVertical: "DotsThreeVertical",
  Eraser: "Eraser", ExternalLink: "ArrowSquareOut", Eye: "Eye", EyeOff: "EyeSlash", FileText: "FileText", FileUp: "FileArrowUp",
  Fish: "Fish", Flame: "Fire", FlaskConical: "Flask", Gauge: "Gauge", GlassWater: "Drop", HandHelping: "HandWaving", History: "ClockCounterClockwise",
  Home: "House", House: "House", Hourglass: "Hourglass", IceCreamCone: "IceCream", ImagePlus: "ImageSquare", ImageUp: "Image", Info: "Info",
  KeyRound: "Key", Layers: "Stack", LayoutDashboard: "SquaresFour", Link2: "LinkSimple", List: "ListBullets", Loader2: "CircleNotch",
  Lock: "LockSimple", LogIn: "SignIn", LogOut: "SignOut", MapPin: "MapPin", Martini: "Martini", MessageSquareText: "ChatText", Minus: "Minus",
  MonitorSmartphone: "Devices", OctagonX: "XCircle", PackageCheck: "SealCheck", Package: "Package", Package2: "Package", PackageSearch: "Binoculars",
  PackageX: "Prohibit", PanelLeft: "SidebarSimple", Pencil: "PencilSimple", Phone: "Phone", PieChart: "ChartPieSlice", Pizza: "Pizza", Plus: "Plus",
  Printer: "Printer", QrCode: "QrCode", ReceiptText: "Receipt", Receipt: "Receipt", RefreshCw: "ArrowsClockwise", Salad: "Carrot", Sandwich: "Hamburger",
  Save: "FloppyDisk", Scale: "Scales", ScanLine: "Scan", ScrollText: "Scroll", Search: "MagnifyingGlass", Send: "PaperPlaneTilt", Settings: "Gear",
  Shield: "Shield", ShieldAlert: "ShieldWarning", ShieldCheck: "ShieldCheck", ShoppingBag: "ShoppingBag", ShoppingCart: "ShoppingCartSimple",
  SlidersHorizontal: "SlidersHorizontal", Smartphone: "DeviceMobile", Soup: "BowlSteam", Star: "Star", Store: "Storefront", Table: "Table",
  Timer: "Timer", Trash2: "Trash", Undo2: "ArrowUUpLeft", TrendingDown: "TrendDown", TrendingUp: "TrendUp", Truck: "Truck", Upload: "UploadSimple", User: "User",
  UserCog: "UserGear", UserPlus: "UserPlus", Users: "Users", UsersRound: "UsersThree", UtensilsCrossed: "ForkKnife", Utensils: "ForkKnife",
  Snowflake: "Snowflake", Wallet: "Wallet", WalletCards: "Cardholder", Warehouse: "Warehouse", WifiOff: "WifiSlash", Wifi: "WifiHigh", Wine: "Wine", X: "X", XCircle: "XCircle",
  // Used by the desktop till app.
  Activity: "Pulse", Ban: "Prohibit", Circle: "Circle", DownloadCloud: "CloudArrowDown", Edit3: "PencilSimpleLine", Filter: "Funnel", Globe: "Globe",
  GripVertical: "DotsSixVertical", ListOrdered: "ListNumbers", Menu: "List", RotateCw: "ArrowClockwise", Settings2: "Faders", Sparkles: "Sparkle",
  Square: "Square", ToggleLeft: "ToggleLeft", ToggleRight: "ToggleRight", UploadCloud: "CloudArrowUp", Wrench: "Wrench", Zap: "Lightning",
};

// Only strokes: the two-tone cut would put a grey box behind them.
const LINE = new Set(
  ("Plus Minus X Check CaretDown CaretLeft CaretRight CaretUp CaretUpDown ArrowDown ArrowLeft ArrowRight ArrowUp " +
    "ArrowsLeftRight ArrowUpRight ArrowsClockwise ArrowClockwise ArrowSquareOut CircleNotch DotsThreeVertical DotsSixVertical List ListBullets " +
    "ListNumbers ListChecks SlidersHorizontal Faders TrendUp TrendDown At LinkSimple DownloadSimple UploadSimple SignIn SignOut Scan Pulse").split(" "),
);
// Also drawn thick, for tiny sizes (asked for with strokeWidth 2.5 or more).
const BOLD = new Set(["Check", "Plus", "Minus", "X", "Clock"]);
// Also drawn solid (asked for with the class "fill-current").
const FILL = new Set(["Star"]);

// ---- which names does the code use?
const used = new Set();
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".next", "dist", "src-tauri", "icons"].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx?|jsx?)$/.test(e.name)) {
      const s = fs.readFileSync(p, "utf8");
      const re = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["'](?:lucide-react|@\/components\/icons)["']/g;
      let m;
      while ((m = re.exec(s))) {
        for (let n of m[1].split(",")) {
          n = n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
          if (n) used.add(n);
        }
      }
    }
  }
}
for (const d of scanDirs) if (fs.existsSync(d)) walk(d);
for (const t of ["LucideIcon", "IconType", "IconProps"]) used.delete(t);

const defsDir = path.resolve("node_modules/@phosphor-icons/react/dist/defs");
const names = [...used].sort();
const targetOf = (name) => MAP[name] ?? MAP[name.replace(/Icon$/, "")];
const missing = names.filter((n) => !targetOf(n) || !fs.existsSync(path.join(defsDir, targetOf(n) + ".es.js")));
if (missing.length) {
  console.error("No drawing chosen for: " + missing.join(" ") + "\nAdd them to MAP in scripts/gen-icons.mjs.");
  process.exit(1);
}

// ---- write the files
const glyphDir = path.join(outDir, "glyphs");
fs.rmSync(glyphDir, { recursive: true, force: true });
fs.mkdirSync(glyphDir, { recursive: true });

// React's static markup → JSX (close tags are fine; only attribute names differ).
const toJsx = (html) => html.replace(/\s([a-z]+(?:-[a-z]+)+)=/g, (_, a) => " " + a.replace(/-([a-z])/g, (__, c) => c.toUpperCase()) + "=");

const targets = [...new Set(names.map(targetOf))].sort();
for (const t of targets) {
  const weights = (await import(pathToFileURL(path.join(defsDir, t + ".es.js")).href)).default;
  const cut = (w) => toJsx(renderToStaticMarkup(weights.get(w)));
  const parts = [`<>${cut(LINE.has(t) ? "regular" : "duotone")}</>`];
  if (BOLD.has(t) || FILL.has(t)) parts.push(BOLD.has(t) ? `<>${cut("bold")}</>` : "null");
  if (FILL.has(t)) parts.push(`<>${cut("fill")}</>`);
  fs.writeFileSync(
    path.join(glyphDir, t + ".tsx"),
    `// GENERATED by scripts/gen-icons.mjs. Drawing: Phosphor Icons "${t}" (MIT licence).\nimport { glyph } from "../glyph";\n\nexport default /*#__PURE__*/ glyph(${parts.join(", ")});\n`,
  );
}

fs.writeFileSync(
  path.join(outDir, "index.ts"),
  `// GENERATED by scripts/gen-icons.mjs — the one place icons come from.\n// One line per name the screens use; the drawings are in ./glyphs.\nexport type { IconProps, IconType } from "./glyph";\n${names
    .map((n) => `export { default as ${n} } from "./glyphs/${targetOf(n)}";`)
    .join("\n")}\n`,
);
// Tells the bundler these files only declare things, so unused icons are left out of a page.
fs.writeFileSync(path.join(outDir, "package.json"), JSON.stringify({ sideEffects: false }, null, 2) + "\n");

console.log(`wrote ${names.length} names → ${targets.length} drawings in ${outDir}`);
