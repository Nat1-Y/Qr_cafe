"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";
import { PencilIcon, PlusIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { CashierDepartmentsAction } from "@/components/staff/cashier-departments-action";
import { StorekeeperStoresAction } from "@/components/staff/store-picker";
import { StorekeeperPagesAction } from "@/components/staff/storekeeper-pages";
import { SignInQrAction } from "@/components/staff/sign-in-qr";
import { ManageAccessAction } from "@/components/staff/manage-access-action";
import { StaffFormDialog, type StaffRow } from "@/components/staff/staff-form-dialog";
import { Users } from "@/lib/resources";
import { usesSignInQr } from "@/lib/person";
import { roleLabel } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

/** Order of the job groups on the page; any other job comes after these. */
const GROUP_ORDER = [
  "cafe_waiter",
  "waiter",
  "cashier",
  "cafe_cashier",
  "tablet",
  "host",
  "admin",
  "supervisor",
  "housekeeping",
  "fb_manager",
  "finance",
  "accountant",
  "storekeeper",
  "buyer",
  "purchaser",
  "control_person",
];

/** Several old role names mean the same job: keep them in one group. */
const SAME_JOB: Record<string, string> = {
  waiter: "cafe_waiter",
  cafe_cashier: "cashier",
  kitchen: "tablet",
  kitchen_staff: "tablet",
  barista: "tablet",
};

const PLURAL: Record<string, string> = {
  cafe_waiter: "Waiters",
  cashier: "Cashiers",
  tablet: "Tablet",
  host: "Hosts",
  admin: "Managers",
  supervisor: "Supervisors",
  housekeeping: "Housekeepers",
  fb_manager: "Food & drinks managers",
  finance: "Finance",
  accountant: "Accountants",
  storekeeper: "Storekeepers",
  buyer: "Buyers",
  purchaser: "Purchasers",
  control_person: "Control people",
};

const groupTitle = (job: string) => PLURAL[job] ?? roleLabel(job);

const personName = (r: StaffRow) => r.full_name || r.name || r.username || "Staff";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

/**
 * Staff accounts, one group per job (Waiters, Cashiers, Kitchen…). Each row
 * opens the person's own page; the buttons on the right change their PIN and
 * job, their cashier sections, or turn the account off.
 */
export function StaffAccounts({
  addOpen,
  onAddOpenChange,
}: {
  addOpen: boolean;
  onAddOpenChange: (open: boolean) => void;
}) {
  const [rows, setRows] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [job, setJob] = useState<string>("all");
  const [editing, setEditing] = useState<StaffRow | null>(null);
  const [addRole, setAddRole] = useState<string>("cafe_waiter");

  const reload = useCallback(async () => {
    try {
      const list = await Users.list();
      setRows(Array.isArray(list) ? list : []);
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't load staff. Please try again."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const groups = useMemo(() => {
    const map = new Map<string, StaffRow[]>();
    for (const r of rows) {
      const key = SAME_JOB[r.role] ?? r.role;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    }
    const rank = (k: string) => {
      const i = GROUP_ORDER.indexOf(k);
      return i === -1 ? GROUP_ORDER.length : i;
    };
    return Array.from(map.entries())
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .map(([key, people]) => ({
        key,
        people: people.sort(
          (a, b) =>
            Number(b.is_active) - Number(a.is_active) || personName(a).localeCompare(personName(b)),
        ),
      }));
  }, [rows]);

  const term = search.trim().toLowerCase();
  const shown = groups
    .filter((g) => job === "all" || g.key === job)
    .map((g) => ({
      ...g,
      people: term
        ? g.people.filter((p) =>
            `${personName(p)} ${p.username ?? ""} ${p.phone ?? ""}`.toLowerCase().includes(term),
          )
        : g.people,
    }))
    .filter((g) => g.people.length > 0);

  async function toggle(row: StaffRow) {
    try {
      await Users.toggle(row.id);
      toast.success(row.is_active ? `${personName(row)} is turned off` : `${personName(row)} is turned on`);
      await reload();
    } catch (e: any) {
      toast.error(friendlyError(e));
    }
  }

  function addTo(role: string) {
    setAddRole(role);
    onAddOpenChange(true);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          <JobChip active={job === "all"} onClick={() => setJob("all")}>
            Everyone <span className="opacity-60">{rows.length}</span>
          </JobChip>
          {groups.map((g) => (
            <JobChip key={g.key} active={job === g.key} onClick={() => setJob(g.key)}>
              {groupTitle(g.key)} <span className="opacity-60">{g.people.length}</span>
            </JobChip>
          ))}
        </div>
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name or phone"
          wrapperClassName="sm:w-72"
        />
      </div>

      {loading ? (
        <div className="space-y-3">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-card" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-card bg-card px-6 py-14 text-center shadow-soft">
          <p className="text-base font-semibold">No staff yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add your waiters, cashiers and kitchen staff. Each one gets a 4-number PIN.
          </p>
          <Button className="mt-5" onClick={() => addTo("cafe_waiter")}>
            <PlusIcon />
            Add staff
          </Button>
        </div>
      ) : shown.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">Nobody matches.</p>
      ) : (
        shown.map((g) => (
          <section key={g.key} className="rounded-card bg-card shadow-soft">
            <header className="flex items-center justify-between px-5 pb-2 pt-4">
              <h3 className="text-base font-semibold">
                {groupTitle(g.key)}
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  {g.people.length}
                </span>
              </h3>
              <Button variant="ghost" size="sm" onClick={() => addTo(g.key)}>
                <PlusIcon />
                Add
              </Button>
            </header>
            <ul className="pb-2">
              {g.people.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-col gap-2 px-5 py-3 transition hover:bg-muted/40 sm:flex-row sm:items-center sm:justify-between">
                  <Link
                    href={`/dashboard/staff/${p.id}`}
                    className="flex min-w-0 items-center gap-3">
                    <span
                      className={cn(
                        "flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                        p.is_active ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                      )}>
                      {initials(personName(p)) || "?"}
                    </span>
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "block truncate font-medium hover:underline",
                          !p.is_active && "text-muted-foreground",
                        )}>
                        {personName(p)}
                      </span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {[p.username, p.phone].filter(Boolean).join(" · ") || "—"}
                      </span>
                    </span>
                    {!p.is_active && <Badge variant="muted">Turned off</Badge>}
                  </Link>

                  <div className="flex flex-wrap items-center gap-1 sm:justify-end">
                    {(p.role === "cashier" || p.role === "cafe_cashier") && (
                      <CashierDepartmentsAction userId={p.id} userName={personName(p)} />
                    )}
                    {p.role === "storekeeper" && <StorekeeperStoresAction userId={p.id} userName={personName(p)} />}
                    {p.role === "storekeeper" && <StorekeeperPagesAction userId={p.id} userName={personName(p)} />}
                    {p.is_active && usesSignInQr(p.role) && (
                      <SignInQrAction userId={p.id} userName={personName(p)} />
                    )}
                    <ManageAccessAction
                      userId={p.id}
                      userName={personName(p)}
                      currentRole={p.role}
                      onSaved={reload}
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Edit name or phone"
                      onClick={() => setEditing(p)}>
                      <PencilIcon />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => toggle(p)}>
                      {p.is_active ? "Turn off" : "Turn on"}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      <StaffFormDialog
        open={addOpen || !!editing}
        onOpenChange={(open) => {
          if (open) return;
          onAddOpenChange(false);
          setEditing(null);
        }}
        editing={editing}
        defaultRole={addRole}
        onSaved={reload}
      />
    </div>
  );
}

function JobChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full px-3.5 py-1.5 text-sm font-semibold transition",
        active ? "bg-primary text-primary-foreground" : "bg-card text-foreground shadow-soft hover:bg-muted",
      )}>
      {children}
    </button>
  );
}
