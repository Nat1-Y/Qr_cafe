"use client";

import { t, tn, tr } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/i18n/toast";
import {
  CheckIcon,
  ChevronDownIcon,
  HistoryIcon,
  InfoIcon,
  LockIcon,
  MapPinIcon,
  SaveIcon,
} from "@/components/icons";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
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
  resourceUsable,
  switchOn,
  type Resource,
  type SwitchKey,
} from "@/lib/shared/role-rules";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// The owner's Roles page. Each role starts with what its work needs (see
// lib/shared/role-rules.ts, shared with the server). Things a role needs are
// locked on; the money and the settings are locked off for floor staff and
// not even shown. The owner turns the rest on or off, then saves.

type StockLocation = { id: string; name: string };
type RoleRow = { role: string; permissions: PermissionMatrix; starting: PermissionMatrix; saved: boolean };

const SWITCH_LABELS: Record<SwitchKey, string> = {
  see: "See",
  add: "Add",
  change: "Change",
  take: "Take payments",
  cancel: "Can cancel",
  tick: "Tick done",
  move: "Move items",
  work: "Use",
};

const AREAS: { title: string; items: { id: Resource; label: string; help: string }[] }[] = [
  {
    title: "Orders and money",
    items: [
      { id: "orders", label: "Orders", help: "Add = take new orders. Change = add items, mark ready or served." },
      { id: "order_cancellation", label: "Cancel orders", help: "Cancel an order that was already sent." },
      { id: "payments", label: "Payments", help: "Money taken. Take payments = confirm that a bill is paid." },
      { id: "items_sold", label: "Items sold", help: "What was sold, item by item, with the money." },
      { id: "reports", label: "Reports", help: "Sales reports, and the daily report on Telegram." },
      { id: "expenses", label: "Expenses", help: "Money spent." },
      { id: "customers", label: "Company accounts", help: "Companies that eat now and pay later." },
    ],
  },
  {
    title: "Menu and tables",
    items: [
      { id: "menu", label: "Menu", help: "Items and prices. Change = add, edit or remove items." },
      { id: "tables", label: "Tables", help: "The café's tables." },
      { id: "housekeeping", label: "Housekeeping", help: "The cleaning list. Tick done = mark a job as done." },
    ],
  },
  {
    title: "Store and buying",
    items: [
      { id: "inventory", label: "Inventory", help: "What is in each store, and how much." },
      { id: "transfers", label: "Move items", help: "Move items from one store to another." },
      { id: "stock_locations", label: "Store locations", help: "The list of stores." },
      { id: "procurement", label: "Buying", help: "Ask for items to buy. Who approves, buys and pays is fixed by role." },
    ],
  },
  {
    title: "Staff and settings",
    items: [
      { id: "staff", label: "Staff", help: "The staff list. Change = add people, change PINs, turn people off." },
      { id: "staff_penalty", label: "Staff warnings & fines", help: "Write a warning or a fine for someone." },
      { id: "settings", label: "Settings", help: "Order rules, QR ordering, Telegram and other café settings." },
      { id: "payment_methods", label: "Payment types", help: "Cash, telebirr, bank and the others." },
      { id: "devices", label: "Devices", help: "Tills and phones that can sign in." },
      { id: "roles", label: "Roles", help: "This page." },
    ],
  },
];

const ROLE_INFO: Record<string, string> = {
  cafe_waiter: "Takes orders at the tables on the waiter phone.",
  cashier: "Takes the money and confirms each bill.",
  kitchen_staff: "Makes the food and marks orders ready.",
  barista: "Makes the drinks and marks orders ready.",
  host: "Welcomes guests and gives them a table.",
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

  const flip = (resource: Resource, key: SwitchKey, on: boolean) =>
    edit((m) => {
      const def = SWITCHES[resource].find((s) => s.key === key)!;
      for (const a of def.actions) m[resource][a] = on;
      // Seeing is needed for everything else; no "see" means nothing.
      if (key === "see" && !on) for (const s of SWITCHES[resource]) for (const a of s.actions) m[resource][a] = false;
      if (key !== "see" && on && SWITCHES[resource][0]?.key === "see") m[resource].read = true;
      if (on && STORE_RESOURCES.includes(resource) && !(m[resource].locations ?? []).length) {
        m[resource].locations = [ALL_STORES];
      }
    });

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

  // Roles with people first; the rest behind "More roles".
  const inUse = CONFIGURABLE_ROLES.filter((r) => (people[r.value] ?? 0) > 0);
  const others = CONFIGURABLE_ROLES.filter((r) => !(people[r.value] ?? 0));
  const shownOthers = showAll || !inUse.length ? others : others.filter((r) => r.value === role || changed.includes(r.value));

  const roleChip = (r: (typeof CONFIGURABLE_ROLES)[number]) => {
    const n = people[r.value] ?? 0;
    const active = role === r.value;
    return (
      <button
        key={r.value}
        type="button"
        onClick={() => setRole(r.value)}
        className={cn(
          "relative flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors",
          active ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-accent",
        )}>
        {r.label}
        {n > 0 ? (
          <span className={cn("text-xs", active ? "text-primary-foreground/80" : "text-muted-foreground")}>{n}</span>
        ) : null}
        {changed.includes(r.value) ? (
          <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-amber-500" aria-label={t("Not saved yet")} />
        ) : null}
      </button>
    );
  };

  // Resources that are locked off for this role: not shown, only named.
  const neverList = AREAS.flatMap((a) => a.items).filter((i) => !resourceUsable(role, i.id));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Roles"
        description="Choose what each role can see and do. Owners can always do everything."
      />

      {/* Role picker */}
      {loading ? (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-11 w-28 rounded-full" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {inUse.length ? (
            <div className="flex flex-wrap gap-2">{inUse.map(roleChip)}</div>
          ) : null}
          {shownOthers.length ? (
            <div className="flex flex-wrap items-center gap-2">
              {inUse.length ? (
                <span className="text-muted-foreground mr-1 text-xs">No one has these roles yet:</span>
              ) : null}
              {shownOthers.map(roleChip)}
            </div>
          ) : null}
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
        <CardContent className="space-y-6 p-5 sm:p-6">
          {/* Role heading */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold">{label}</h2>
              <p className="text-muted-foreground text-sm">{ROLE_INFO[role]}</p>
              {!loading && !fixed ? (
                <p className="text-xs">
                  {atStart ? (
                    <span className="text-muted-foreground">Starting settings for this role.</span>
                  ) : (
                    <span className="text-amber-700">Changed from the starting settings.</span>
                  )}
                </p>
              ) : null}
            </div>
            {!loading && !fixed && !atStart ? (
              <Button variant="ghost" size="sm" onClick={backToStart}>
                <HistoryIcon />
                Back to the starting settings
              </Button>
            ) : null}
          </div>

          {loading || !matrix ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : fixed ? (
            <FixedRoleNote />
          ) : (
            <>
              {AREAS.map((area) => {
                const items = area.items.filter((i) => resourceUsable(role, i.id));
                if (!items.length) return null;
                return (
                  <section key={area.title} className="space-y-1">
                    <h3 className="text-muted-foreground pb-1 text-xs font-semibold uppercase tracking-wide">
                      {area.title}
                    </h3>
                    <div className="divide-border/60 divide-y">
                      {items.map((item) => (
                        <ResourceLine
                          key={item.id}
                          role={role}
                          resource={item.id}
                          label={item.label}
                          help={item.help}
                          matrix={matrix}
                          locations={locations}
                          onFlip={flip}
                          onStores={setStores}
                        />
                      ))}
                    </div>
                  </section>
                );
              })}

              {neverList.length ? (
                <div className="bg-muted/50 flex gap-3 rounded-xl p-4 text-sm">
                  <LockIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                  <div className="space-y-1">
                    <p className="font-medium">{t("Never for a {role}", { role: tr(label) })}</p>
                    <p className="text-muted-foreground">
                      {neverList.map((i) => t(i.label)).join(" · ")}
                    </p>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <div className="text-muted-foreground flex gap-2 text-xs">
        <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
        <p>
          A lock means the role always has it, or never can. Changes work at once on the waiter and
          cashier phones, and when the person opens the next page here. The desktop till keeps its own
          rules.
        </p>
      </div>

      {/* Save bar: only when something changed */}
      {changed.length ? (
        <div className="bg-card/95 sticky bottom-4 z-30 rounded-2xl shadow-[0_8px_32px_rgba(0,0,0,0.10)] backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <p className="text-sm">
              {tn(changed.length, "{n} role changed, not saved yet", "{n} roles changed, not saved yet")}
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setDraft({})} disabled={saving}>
                Undo
              </Button>
              <Button onClick={save} disabled={saving}>
                <SaveIcon />
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function FixedRoleNote() {
  return (
    <div className="bg-muted/50 flex gap-3 rounded-xl p-4 text-sm">
      <LockIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
      <p className="text-muted-foreground">
        This role has its own short list of pages, so there is nothing to switch here. It never sees
        the orders, the money or the settings.
      </p>
    </div>
  );
}

function ResourceLine({
  role,
  resource,
  label,
  help,
  matrix,
  locations,
  onFlip,
  onStores,
}: {
  role: string;
  resource: Resource;
  label: string;
  help: string;
  matrix: PermissionMatrix;
  locations: StockLocation[];
  onFlip: (resource: Resource, key: SwitchKey, on: boolean) => void;
  onStores: (resource: Resource, stores: string[]) => void;
}) {
  const row = matrix[resource];
  const switches = SWITCHES[resource].filter((s) => lockOf(role, resource, s.key) !== "off");
  const seeing = !!row?.read;

  return (
    <div className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-muted-foreground text-xs">{help}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 sm:justify-end">
        {switches.map((s) => {
          const lock = lockOf(role, resource, s.key);
          const on = switchOn(row, s);
          return (
            <label
              key={s.key}
              className={cn(
                "flex items-center gap-2 text-sm",
                lock ? "cursor-default" : "cursor-pointer",
              )}
              title={lock === "on" ? t("Needed for their work") : undefined}>
              <Switch
                checked={on}
                disabled={!!lock}
                onCheckedChange={(v) => onFlip(resource, s.key, v)}
              />
              <span className={cn(!on && "text-muted-foreground")}>{SWITCH_LABELS[s.key]}</span>
              {lock === "on" ? <LockIcon className="text-muted-foreground size-3.5" /> : null}
            </label>
          );
        })}
        {STORE_RESOURCES.includes(resource) && seeing ? (
          <StorePicker
            locations={locations}
            selected={row?.locations ?? []}
            onChange={(stores) => onStores(resource, stores)}
          />
        ) : null}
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
        <Button
          variant="ghost"
          size="sm"
          className={cn("h-8 gap-1.5", count === 0 && !all && "text-amber-700")}>
          <MapPinIcon className="size-3.5" />
          {summary}
          <ChevronDownIcon className="size-3.5" />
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
                "flex size-4 items-center justify-center rounded",
                all ? "bg-primary text-primary-foreground" : "bg-muted",
              )}>
              {all ? <CheckIcon className="size-3" /> : null}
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
