"use client";

import { t, tn, tr } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/i18n/toast";
import {
  BanknoteIcon,
  BarChart3Icon,
  BoxesIcon,
  BroomIcon,
  Building2Icon,
  CheckIcon,
  ChevronDownIcon,
  ClipboardListIcon,
  CreditCardIcon,
  EyeIcon,
  KeyRoundIcon,
  LockIcon,
  MapPinIcon,
  MonitorSmartphoneIcon,
  OctagonXIcon,
  ReceiptTextIcon,
  SaveIcon,
  SettingsIcon,
  ShieldAlertIcon,
  ShoppingCartIcon,
  StoreIcon,
  TableIcon,
  TruckIcon,
  Undo2Icon,
  UsersIcon,
  UtensilsCrossedIcon,
  WalletIcon,
  XIcon,
} from "@/components/icons";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PageHeader } from "@/components/page-header";
import { Permissions, StockLocations, Users } from "@/lib/resources";
import { CONFIGURABLE_ROLES, type PermissionMatrix } from "@/lib/permissions";
import {
  ALL_STORES,
  ROLE_ALIASES,
  SWITCHES,
  STORE_RESOURCES,
  applyLocks,
  isFixedRole,
  lockOf,
  switchOn,
  type Resource,
} from "@/lib/shared/role-rules";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// The owner's Roles page, made as simple as it can be: pick a role, then for
// each thing answer No, Only look or Yes. What a role always has, or can
// never have, is only named, never asked. The rules are in
// lib/shared/role-rules.ts (shared with the server).

type StockLocation = { id: string; name: string };
type RoleRow = { role: string; permissions: PermissionMatrix; starting: PermissionMatrix; saved: boolean };
type Level = "no" | "look" | "yes";
type Icon = React.ComponentType<{ className?: string }>;

const ITEMS: { id: Resource; label: string; yes: string; icon: Icon }[] = [
  { id: "orders", label: "Orders", yes: "Take orders and add to them", icon: ReceiptTextIcon },
  { id: "order_cancellation", label: "Cancel orders", yes: "Cancel an order that was sent", icon: OctagonXIcon },
  { id: "payments", label: "Payments", yes: "Take the money for a bill", icon: BanknoteIcon },
  { id: "items_sold", label: "Items sold", yes: "See what was sold, with the money", icon: ClipboardListIcon },
  { id: "reports", label: "Reports", yes: "See the sales reports", icon: BarChart3Icon },
  { id: "expenses", label: "Expenses", yes: "Write the money spent", icon: WalletIcon },
  { id: "customers", label: "Company accounts", yes: "Companies that pay later", icon: Building2Icon },
  { id: "menu", label: "Menu", yes: "Add and change items and prices", icon: UtensilsCrossedIcon },
  { id: "tables", label: "Tables", yes: "Add and change tables", icon: TableIcon },
  { id: "housekeeping", label: "Housekeeping", yes: "Tick cleaning jobs and send photos", icon: BroomIcon },
  { id: "inventory", label: "Inventory", yes: "Add and change what is in the store", icon: BoxesIcon },
  { id: "transfers", label: "Move items", yes: "Move items between stores", icon: TruckIcon },
  { id: "stock_locations", label: "Store locations", yes: "Add and change stores", icon: StoreIcon },
  { id: "procurement", label: "Buying", yes: "Ask for things to buy", icon: ShoppingCartIcon },
  { id: "staff", label: "Staff", yes: "Add people and change their PIN", icon: UsersIcon },
  { id: "staff_penalty", label: "Staff warnings & fines", yes: "Write a warning or a fine", icon: ShieldAlertIcon },
  { id: "settings", label: "Settings", yes: "Change the café's settings", icon: SettingsIcon },
  { id: "payment_methods", label: "Payment types", yes: "Change cash, telebirr, bank…", icon: CreditCardIcon },
  { id: "devices", label: "Devices", yes: "Add tills and phones", icon: MonitorSmartphoneIcon },
  { id: "roles", label: "Roles", yes: "Open this page", icon: KeyRoundIcon },
];

const ROLE_INFO: Record<string, string> = {
  cafe_waiter: "Takes orders at the tables on the waiter phone.",
  cashier: "Takes the money and confirms each bill.",
  tablet: "Works on a kitchen or bar tablet and marks orders ready.",
  host: "Welcomes guests and gives them a table.",
  supervisor: "Checks the cleaning, keeps the cleaning list and sends problems with a photo.",
  housekeeping: "Keeps the café clean and ticks the cleaning list.",
  admin: "Runs the café day to day for the owner.",
  fb_manager: "Looks after the menu, the stores and the buying.",
  finance: "Looks after the money: payments, expenses and company accounts.",
  accountant: "Checks the money and the reports.",
  buyer: "Buys what the café needs.",
  storekeeper:
    "Has its own pages: their stores, item requests and items sold (amounts only, no money). Choose each storekeeper's stores on the Staff page.",
  purchaser: "Has its own pages: the things to buy and what was bought before.",
  control_person: "Has its own pages: taking each cashier's cash after closing, and small expenses.",
};

// ── Levels: one plain answer per thing ─────────────────────────────────────

/** "Only look" exists only where there is more than looking. */
function levelsOf(resource: Resource): Level[] {
  const defs = SWITCHES[resource];
  return defs.length > 1 && defs[0].key === "see" ? ["no", "look", "yes"] : ["no", "yes"];
}

function levelNow(matrix: PermissionMatrix, resource: Resource): Level {
  const row = matrix[resource];
  const defs = SWITCHES[resource];
  if (defs.every((d) => switchOn(row, d))) return "yes";
  if (defs[0].key === "see" && switchOn(row, defs[0])) return "look";
  return "no";
}

function setLevel(m: PermissionMatrix, resource: Resource, level: Level) {
  SWITCHES[resource].forEach((d, i) => {
    const on = level === "yes" || (level === "look" && i === 0 && d.key === "see");
    for (const a of d.actions) m[resource][a] = on;
  });
  if (STORE_RESOURCES.includes(resource) && level !== "no" && !(m[resource].locations ?? []).length) {
    m[resource].locations = [ALL_STORES];
  }
}

/** Which answers the role's locks allow for this thing. */
function allowedLevels(role: string, resource: Resource): Level[] {
  return levelsOf(resource).filter((level) =>
    SWITCHES[resource].every((d, i) => {
      const on = level === "yes" || (level === "look" && i === 0);
      const lock = lockOf(role, resource, d.key);
      return !lock || (lock === "on") === on;
    }),
  );
}

const LEVEL_TEXT: Record<Level, string> = { no: "No", look: "Only look", yes: "Yes" };

const same = (a: PermissionMatrix | undefined, b: PermissionMatrix | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export default function RolesPermissionsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [role, setRole] = useState<string>(CONFIGURABLE_ROLES[0].value);
  const [rows, setRows] = useState<Record<string, RoleRow>>({});
  // What the owner changed and hasn't saved yet, per role.
  const [draft, setDraft] = useState<Record<string, PermissionMatrix>>({});
  const [locations, setLocations] = useState<StockLocation[]>([]);
  const [people, setPeople] = useState<Record<string, number>>({});
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    const [list, locs, users] = await Promise.all([
      Permissions.list() as Promise<RoleRow[]>,
      (StockLocations.list() as Promise<StockLocation[]>).catch(() => []),
      (Users.list() as Promise<{ role?: string; is_active?: boolean }[]>).catch(() => []),
    ]);
    const map: Record<string, RoleRow> = {};
    for (const r of list) map[r.role] = r;
    const count: Record<string, number> = {};
    for (const u of users) {
      if (!u.role || u.is_active === false) continue;
      const name = ROLE_ALIASES[u.role] ?? u.role;
      count[name] = (count[name] ?? 0) + 1;
    }
    setRows(map);
    setLocations(locs);
    setPeople(count);
  }, []);

  useEffect(() => {
    // Loading on open; the state is set when the answer comes back.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
      .catch((e) => toast.error(friendlyError(e, "Couldn't load what roles can do. Please try again.")))
      .finally(() => setLoading(false));
  }, [load]);

  const changed = useMemo(
    () => Object.keys(draft).filter((r) => !same(draft[r], rows[r]?.permissions)),
    [draft, rows],
  );

  // Don't lose changes by closing the tab.
  useEffect(() => {
    if (!changed.length) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed.length]);

  const row = rows[role];
  const matrix = draft[role] ?? row?.permissions;
  const fixed = isFixedRole(role);
  const atStart = !!row && same(matrix, row.starting);
  const label = CONFIGURABLE_ROLES.find((r) => r.value === role)?.label ?? role;

  const edit = (fn: (m: PermissionMatrix) => void) => {
    if (!matrix) return;
    const next: PermissionMatrix = JSON.parse(JSON.stringify(matrix));
    fn(next);
    setDraft((d) => ({ ...d, [role]: applyLocks(role, next) }));
  };

  const choose = (resource: Resource, level: Level) => edit((m) => setLevel(m, resource, level));
  const setStores = (resource: Resource, stores: string[]) =>
    edit((m) => {
      m[resource].locations = stores;
    });
  const backToStart = () => row && setDraft((d) => ({ ...d, [role]: row.starting }));

  const save = async () => {
    setSaving(true);
    let ok = 0;
    try {
      for (const r of changed) {
        const want = draft[r];
        if (same(want, rows[r]?.starting)) await Permissions.reset(r);
        else await Permissions.save(r, want);
        ok++;
      }
      toast.success(tn(ok, "Saved {n} role", "Saved {n} roles"));
      setDraft({});
      await load();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
      await load().catch(() => undefined);
    } finally {
      setSaving(false);
    }
  };

  // Sort this role's things into: always yes, never, and the ones to choose.
  const always: typeof ITEMS = [];
  const never: typeof ITEMS = [];
  const choices: typeof ITEMS = [];
  for (const item of ITEMS) {
    const allowed = allowedLevels(role, item.id);
    if (allowed.length > 1) choices.push(item);
    else if (allowed[0] === "no" || !allowed.length) never.push(item);
    else always.push(item);
  }

  // Roles with people first; the rest behind "More roles".
  const inUse = CONFIGURABLE_ROLES.filter((r) => (people[r.value] ?? 0) > 0);
  const others = CONFIGURABLE_ROLES.filter((r) => !(people[r.value] ?? 0));
  const shownOthers =
    showAll || !inUse.length ? others : others.filter((r) => r.value === role || changed.includes(r.value));

  const roleChip = (r: (typeof CONFIGURABLE_ROLES)[number]) => {
    const n = people[r.value] ?? 0;
    const active = role === r.value;
    return (
      <button
        key={r.value}
        type="button"
        onClick={() => setRole(r.value)}
        className={cn(
          "relative flex h-12 items-center gap-2 rounded-full px-5 text-base font-medium transition-colors",
          active ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-accent",
        )}>
        {r.label}
        {n > 0 ? (
          <span
            className={cn(
              "rounded-full px-2 text-xs",
              active ? "bg-white/20 text-primary-foreground" : "bg-muted text-muted-foreground",
            )}>
            {n}
          </span>
        ) : null}
        {changed.includes(r.value) ? (
          <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full bg-amber-500" aria-label={t("Not saved yet")} />
        ) : null}
      </button>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Roles" description="Choose what each person can do. Owners can always do everything." />

      {/* Step 1: the role */}
      {loading ? (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-28 rounded-full" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {inUse.length ? <div className="flex flex-wrap gap-2">{inUse.map(roleChip)}</div> : null}
          {shownOthers.length ? <div className="flex flex-wrap gap-2">{shownOthers.map(roleChip)}</div> : null}
          {inUse.length && !showAll && others.length > shownOthers.length ? (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="text-primary text-sm font-medium hover:underline">
              {t("Show {n} more roles", { n: others.length - shownOthers.length })}
            </button>
          ) : null}
        </div>
      )}

      <Card>
        <CardContent className="space-y-6 p-5 sm:p-7">
          {/* The role */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-2xl font-semibold">{label}</h2>
              <p className="text-muted-foreground text-base">{ROLE_INFO[role]}</p>
            </div>
            {!loading && !fixed && !atStart ? (
              <Button variant="ghost" onClick={backToStart}>
                <Undo2Icon />
                Back to the start
              </Button>
            ) : null}
          </div>

          {loading || !matrix ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full rounded-2xl" />
              ))}
            </div>
          ) : fixed ? (
            <div className="bg-muted/60 flex gap-3 rounded-2xl p-5 text-base">
              <LockIcon className="text-muted-foreground mt-1 size-5 shrink-0" />
              <p>Nothing to choose here. This role has its own pages, and never sees the money.</p>
            </div>
          ) : (
            <>
              {/* Always yes */}
              {always.length ? (
                <div className="flex gap-3 rounded-2xl bg-emerald-50 p-4 text-base">
                  <CheckIcon className="mt-1 size-5 shrink-0 text-emerald-600" />
                  <div>
                    <p className="font-medium text-emerald-900">{t("A {role} always can:", { role: tr(label) })}</p>
                    <p className="text-emerald-900/80">{always.map((i) => tr(i.label)).join(" · ")}</p>
                  </div>
                </div>
              ) : null}

              {/* The choices */}
              <div className="space-y-3">
                {choices.map((item) => (
                  <ChoiceRow
                    key={item.id}
                    item={item}
                    level={levelNow(matrix, item.id)}
                    allowed={allowedLevels(role, item.id)}
                    onChoose={(level) => choose(item.id, level)}
                    stores={
                      STORE_RESOURCES.includes(item.id) && levelNow(matrix, item.id) !== "no" ? (
                        <StorePicker
                          locations={locations}
                          selected={matrix[item.id]?.locations ?? []}
                          onChange={(s) => setStores(item.id, s)}
                        />
                      ) : null
                    }
                  />
                ))}
              </div>

              {/* Never */}
              {never.length ? (
                <div className="flex gap-3 rounded-2xl bg-rose-50 p-4 text-base">
                  <XIcon className="mt-1 size-5 shrink-0 text-rose-600" />
                  <div>
                    <p className="font-medium text-rose-900">{t("A {role} can never:", { role: tr(label) })}</p>
                    <p className="text-rose-900/80">{never.map((i) => tr(i.label)).join(" · ")}</p>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      {/* Save bar: only when something changed */}
      {changed.length ? (
        <div className="bg-card/95 sticky bottom-4 z-30 rounded-2xl shadow-[0_8px_32px_rgba(0,0,0,0.12)] backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <p className="text-base font-medium">{t("Don't forget to save")}</p>
            <div className="flex gap-2">
              <Button variant="ghost" size="lg" onClick={() => setDraft({})} disabled={saving}>
                Undo
              </Button>
              <Button size="lg" onClick={save} disabled={saving}>
                <SaveIcon />
                {saving ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** One thing, one question: No / Only look / Yes, in big buttons. */
function ChoiceRow({
  item,
  level,
  allowed,
  onChoose,
  stores,
}: {
  item: (typeof ITEMS)[number];
  level: Level;
  allowed: Level[];
  onChoose: (level: Level) => void;
  stores: React.ReactNode;
}) {
  const Icon = item.icon;
  return (
    <div className="bg-muted/40 flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <span
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-xl",
            level === "no" ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary",
          )}>
          <Icon className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-base font-semibold">{item.label}</p>
          <p className="text-muted-foreground text-sm">
            {level === "look" || !allowed.includes("yes") ? t("Can only look, not change") : item.yes}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {stores}
        <div className="bg-card flex rounded-full p-1" role="radiogroup" aria-label={tr(item.label)}>
          {allowed.map((l) => {
            const on = l === level;
            return (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChoose(l)}
                className={cn(
                  "flex h-11 min-w-[4.5rem] items-center justify-center gap-1.5 rounded-full px-4 text-base font-medium transition-colors",
                  on && l === "no" && "bg-slate-500 text-white",
                  on && l === "look" && "bg-sky-500 text-white",
                  on && l === "yes" && "bg-emerald-600 text-white",
                  !on && "text-muted-foreground hover:bg-accent",
                )}>
                {l === "no" ? <XIcon className="size-4" /> : l === "look" ? <EyeIcon className="size-4" /> : <CheckIcon className="size-4" />}
                {LEVEL_TEXT[l]}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Which stores this role works in. "All stores" also covers stores added
// later; picking stores one by one covers only those.
function StorePicker({
  locations,
  selected,
  onChange,
}: {
  locations: StockLocation[];
  selected: string[];
  onChange: (stores: string[]) => void;
}) {
  const all = selected.includes(ALL_STORES);
  const picked = new Set(all ? locations.map((l) => l.id) : selected);
  const count = locations.filter((l) => picked.has(l.id)).length;
  const summary = all
    ? t("All stores")
    : count === 0
      ? t("No store")
      : t("{n} of {total} stores", { n: count, total: locations.length });

  const toggle = (id: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    onChange(locations.filter((l) => next.has(l.id)).map((l) => l.id));
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" className={cn("h-11 gap-1.5", count === 0 && !all && "text-amber-700")}>
          <MapPinIcon className="size-4" />
          {summary}
          <ChevronDownIcon className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="end">
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => onChange(all ? [] : [ALL_STORES])}
            className="hover:bg-accent flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm">
            <span
              className={cn(
                "flex size-5 items-center justify-center rounded",
                all ? "bg-primary text-primary-foreground" : "bg-muted",
              )}>
              {all ? <CheckIcon className="size-3.5" /> : null}
            </span>
            <span>
              <span className="block font-medium">All stores</span>
              <span className="text-muted-foreground block text-xs">Also stores you add later.</span>
            </span>
          </button>
          {locations.length ? (
            <div className="space-y-2 px-2">
              {locations.map((loc) => (
                <label key={loc.id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={picked.has(loc.id)} onCheckedChange={(v) => toggle(loc.id, v === true)} />
                  {loc.name}
                </label>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground px-2 text-xs">No stores yet.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
