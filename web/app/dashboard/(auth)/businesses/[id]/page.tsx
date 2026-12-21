"use client";

import { t } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeftIcon,
  LogInIcon,
  PlusIcon,
  StoreIcon,
  Trash2Icon,
  UserPlusIcon,
  ReceiptTextIcon,
  BanknoteIcon,
  UsersIcon,
} from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api";
import { impersonateOwner, roleLabel } from "@/lib/auth";
import { formatETB, humanize } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { BrandBadge } from "@/components/brand/brand-badge";
import { BusinessBrandCard } from "@/components/brand/business-brand-card";
import { BusinessLinkCard } from "@/components/brand/business-link-card";
import { OwnerPasswordCard } from "@/components/brand/owner-password-card";
import { OrderScreenCard } from "@/components/brand/order-screen-card";
import { PurchaseStepsCard } from "@/components/brand/purchase-steps-card";
import { NO_BRAND, businessLogoSrc, type BrandInfo } from "@/lib/branding";

type Branch = { id: string; name: string; slug: string; is_active: boolean };
type User = {
  id: string;
  name: string;
  username: string | null;
  role: string;
  is_active: boolean;
  branch_id: string | null;
  branch_name: string | null;
  phone: string | null;
};
type Stats = {
  orders: number;
  revenue: number;
  orders_today: number;
  revenue_today: number;
  users: number;
  branches: number;
};
type Business = {
  id: string;
  name: string;
  slug: string;
  plan: string;
  max_branches: number | null;
  is_active: boolean;
  meta?: { purchase_fb_check?: boolean } | null;
  brand?: BrandInfo;
  owner: { id: string; username: string | null; name: string } | null;
  branches: Branch[];
  users: User[];
  stats: Stats;
};

// Roles a super admin may create here. Branch-scoped roles require a branch.
const BRANCH_SCOPED_ROLES = ["cashier", "kitchen_staff", "cafe_waiter"];
const ROLE_OPTIONS = [
  { value: "owner", label: `${roleLabel("owner")} (all branches)` },
  { value: "admin", label: `${roleLabel("admin")} (all branches)` },
  { value: "cashier", label: `${roleLabel("cashier")} (one branch)` },
  { value: "kitchen_staff", label: `${roleLabel("kitchen_staff")} (one branch)` },
  { value: "cafe_waiter", label: `${roleLabel("cafe_waiter")} (one branch)` },
];

export default function BusinessDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [biz, setBiz] = useState<Business | null>(null);
  const [loading, setLoading] = useState(true);
  const [branchName, setBranchName] = useState("");
  const [busy, setBusy] = useState(false);

  // Add-user dialog state.
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    username: "",
    password: "",
    role: "cashier",
    branch_id: "",
  });
  const [savingUser, setSavingUser] = useState(false);

  function load() {
    return apiFetch<Business>(`/platform/businesses/${id}`)
      .then(setBiz)
      .catch((e) => toast.error(friendlyError(e)))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function addBranch(e: React.FormEvent) {
    e.preventDefault();
    if (!branchName.trim()) return;
    setBusy(true);
    try {
      await apiFetch(`/platform/businesses/${id}/branches`, {
        method: "POST",
        body: JSON.stringify({ name: branchName.trim() }),
      });
      setBranchName("");
      toast.success("Branch added");
      await load();
    } catch (err: any) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteBranch(branchId: string, name: string) {
    if (!confirm(`Delete branch "${name}"? Its devices are removed too. You can't undo this.`)) return;
    setBusy(true);
    try {
      await apiFetch(`/platform/businesses/${id}/branches/${branchId}`, {
        method: "DELETE",
      });
      toast.success("Branch deleted");
      await load();
    } catch (err: any) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteBusiness() {
    if (!biz) return;
    if (
      !confirm(
        `Delete "${biz.name}"? This deletes the business, its ${biz.branches.length} branch(es) and all its staff for good. You can't undo this.`,
      )
    )
      return;
    setBusy(true);
    try {
      await apiFetch(`/platform/businesses/${id}`, { method: "DELETE" });
      toast.success("Business deleted");
      router.push("/dashboard/businesses");
    } catch (err: any) {
      toast.error(friendlyError(err));
      setBusy(false);
    }
  }

  async function loginAsOwner() {
    if (!biz?.owner) return;
    setBusy(true);
    try {
      await impersonateOwner(id);
      toast.success(`Signed in as ${biz.owner.username ?? biz.owner.name}`);
      router.push("/dashboard/home");
    } catch (err: any) {
      toast.error(friendlyError(err));
      setBusy(false);
    }
  }

  async function toggleActive() {
    if (!biz) return;
    setBusy(true);
    try {
      await apiFetch(`/platform/businesses/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !biz.is_active }),
      });
      toast.success(biz.is_active ? "Business paused" : "Business turned on");
      await load();
    } catch (err: any) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  const roleNeedsBranch = BRANCH_SCOPED_ROLES.includes(form.role);

  async function submitUser(e: React.FormEvent) {
    e.preventDefault();
    if (!form.username.trim() || form.password.length < 8) {
      toast.error("Enter a username and a password with at least 8 characters.");
      return;
    }
    if (roleNeedsBranch && !form.branch_id) {
      toast.error("Pick a branch for this role.");
      return;
    }
    setSavingUser(true);
    try {
      await apiFetch(`/platform/users`, {
        method: "POST",
        body: JSON.stringify({
          business_id: id,
          branch_id: roleNeedsBranch ? form.branch_id : null,
          name: form.name.trim() || form.username.trim(),
          username: form.username.trim(),
          password: form.password,
          role: form.role,
        }),
      });
      toast.success(`User "${form.username.trim()}" added`);
      setAddUserOpen(false);
      setForm({ name: "", username: "", password: "", role: "cashier", branch_id: "" });
      await load();
    } catch (err: any) {
      toast.error(friendlyError(err));
    } finally {
      setSavingUser(false);
    }
  }

  async function toggleUser(u: User) {
    setBusy(true);
    try {
      await apiFetch(`/platform/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !u.is_active }),
      });
      toast.success(u.is_active ? "User turned off" : "User turned on");
      await load();
    } catch (err: any) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteUser(u: User) {
    if (!confirm(`Delete user "${u.username ?? u.name}"? You can't undo this.`)) return;
    setBusy(true);
    try {
      await apiFetch(`/platform/users/${u.id}`, { method: "DELETE" });
      toast.success("User deleted");
      await load();
    } catch (err: any) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Skeleton className="h-64 w-full" />;
  if (!biz) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/dashboard/businesses">
              <ArrowLeftIcon />
            </Link>
          </Button>
          <BrandBadge src={businessLogoSrc(biz.id, biz.brand)} name={biz.name} className="size-16 text-xl" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{biz.name}</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={loginAsOwner}
            disabled={busy || !biz.owner}
            title={!biz.owner ? "This business has no owner account yet." : undefined}>
            <LogInIcon />
            Sign in as owner
          </Button>
          <Button
            variant={biz.is_active ? "outline" : "default"}
            onClick={toggleActive}
            disabled={busy}>
            {biz.is_active ? "Pause" : "Turn on"}
          </Button>
          <Button variant="destructive" onClick={deleteBusiness} disabled={busy}>
            <Trash2Icon />
            Delete
          </Button>
        </div>
      </div>

      {/* Activity metrics for this business */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Orders"
          icon={ReceiptTextIcon}
          value={biz.stats.orders.toLocaleString()}
          sub={t("{localeString} today", { localeString: biz.stats.orders_today.toLocaleString() })}
        />
        <StatCard
          label="Money in"
          icon={BanknoteIcon}
          value={formatETB(biz.stats.revenue)}
          sub={t("{amount} today", { amount: formatETB(biz.stats.revenue_today) })}
        />
        <StatCard
          label="Staff"
          icon={UsersIcon}
          value={String(biz.stats.users)}
        />
        <StatCard
          label="Branches"
          icon={StoreIcon}
          value={
            biz.max_branches != null
              ? `${biz.branches.length} / ${biz.max_branches}`
              : String(biz.branches.length)
          }
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-muted-foreground">Package</CardTitle>
          </CardHeader>
          <CardContent className="text-lg font-medium">{humanize(biz.plan)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-muted-foreground">Owner</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="font-medium">{biz.owner?.name ?? "—"}</div>
            <div className="text-muted-foreground text-xs">
              {biz.owner?.username}
            </div>
          </CardContent>
        </Card>
      </div>

      <BusinessLinkCard businessId={biz.id} slug={biz.slug} onChange={(slug) => setBiz((b) => (b ? { ...b, slug } : b))} />

      <OwnerPasswordCard owner={biz.owner} />

      <OrderScreenCard businessId={biz.id} />

      <PurchaseStepsCard
        businessId={biz.id}
        on={biz.meta?.purchase_fb_check === true}
        branches={biz.branches}
        users={biz.users}
        onChange={(on) => setBiz((b) => (b ? { ...b, meta: { ...(b.meta ?? {}), purchase_fb_check: on } } : b))}
      />

      <BusinessBrandCard
        businessId={biz.id}
        name={biz.name}
        brand={biz.brand ?? NO_BRAND}
        onChange={(brand) => setBiz((b) => (b ? { ...b, brand } : b))}
      />

      <Card>
        <CardHeader>
          <CardTitle>Branches</CardTitle>
          <CardDescription>Each branch has its own tills.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={addBranch} className="flex gap-2">
            <Input
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="New branch name"
            />
            <Button type="submit" disabled={busy}>
              <PlusIcon />
              Add
            </Button>
          </form>

          <div className="divide-y rounded-md border">
            {biz.branches.length === 0 ? (
              <div className="text-muted-foreground p-6 text-center text-sm">
                No branches yet.
              </div>
            ) : (
              biz.branches.map((br) => (
                <div key={br.id} className="flex items-center gap-3 p-3">
                  <div className="flex size-8 items-center justify-center rounded-md border">
                    <StoreIcon className="text-muted-foreground size-4" />
                  </div>
                  <div className="flex-1">
                    <div className="font-medium">{br.name}</div>
                  </div>
                  <span className="text-muted-foreground text-xs">
                    {br.is_active ? "Active" : "Not active"}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive"
                    disabled={busy}
                    onClick={() => deleteBranch(br.id, br.name)}>
                    <Trash2Icon />
                  </Button>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>Staff &amp; users</CardTitle>
            <CardDescription>
              People who can sign in to this business.
            </CardDescription>
          </div>
          <Button
            onClick={() => setAddUserOpen(true)}
            disabled={busy || biz.branches.length === 0}
            title={
              biz.branches.length === 0
                ? "Add a branch before you add staff"
                : undefined
            }>
            <UserPlusIcon />
            Add user
          </Button>
        </CardHeader>
        <CardContent>
          <div className="divide-y rounded-md border">
            {biz.users.length === 0 ? (
              <div className="text-muted-foreground p-6 text-center text-sm">
                No users yet.
              </div>
            ) : (
              biz.users.map((u) => (
                <div key={u.id} className="flex items-center gap-3 p-3">
                  <div className="flex-1">
                    <div className="font-medium">{u.username ?? u.name}</div>
                    {u.name !== u.username && (
                      <div className="text-muted-foreground text-xs">{u.name}</div>
                    )}
                  </div>
                  <Badge variant="muted">
                    {roleLabel(u.role)}
                  </Badge>
                  <span className="text-muted-foreground hidden text-xs sm:inline">
                    {u.branch_name ?? "All branches"}
                  </span>
                  <Badge variant={u.is_active ? "success" : "muted"}>
                    {u.is_active ? "Active" : "Turned off"}
                  </Badge>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => toggleUser(u)}>
                    {u.is_active ? "Turn off" : "Turn on"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive"
                    disabled={busy}
                    onClick={() => deleteUser(u)}>
                    <Trash2Icon />
                  </Button>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      <Dialog open={addUserOpen} onOpenChange={setAddUserOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Add user to {name}", { name: biz.name })}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitUser} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Full name</label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Example: Abel Tesfaye"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Username</label>
                <Input
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  autoComplete="off"
                  placeholder="Name they sign in with"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Password</label>
                <Input
                  type="text"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder="At least 4 characters"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Role</label>
                <select
                  className="h-10 rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50 w-full"
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value })}>
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">
                  {roleNeedsBranch ? t("Branch") : t("Branch (not needed)")}
                </label>
                <select
                  className="h-10 rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50 w-full"
                  disabled={!roleNeedsBranch}
                  value={form.branch_id}
                  onChange={(e) => setForm({ ...form, branch_id: e.target.value })}>
                  <option value="">Pick a branch</option>
                  {biz.branches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddUserOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingUser}>
                {savingUser ? "Adding…" : "Add user"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// KPI card: muted label, big number. The icon prop is accepted but not shown.
function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: typeof StoreIcon;
}) {
  return (
    <div className="min-w-0 rounded-card bg-card shadow-soft px-5 py-4">
      <p className="truncate text-meta text-muted-foreground">{label}</p>
      <p className="mt-1 text-kpi leading-tight break-words text-foreground">{value}</p>
      {sub && <p className="mt-0.5 truncate text-meta text-muted-foreground">{sub}</p>}
    </div>
  );
}
