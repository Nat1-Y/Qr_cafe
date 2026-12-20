"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRightIcon, PencilIcon, PlusIcon, Trash2Icon, TrendingUpIcon } from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DataTable, type Column } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { Expenses } from "@/lib/resources";
import { formatETB, shortDate, humanize } from "@/lib/format";
import { EXPENSE_CATEGORIES, categoryLabel, expenseAmount, ymd } from "@/lib/profit";
import { friendlyError } from "@/lib/errors";
import { tones } from "@/components/layout/sidebar/nav-data";
import { cn } from "@/lib/utils";

type Expense = {
  id: string;
  category: string;
  description: string | null;
  amount: number;
  amount_cents: number;
  payment_method: string | null;
  expense_date: string;
  recorded_by_name: string | null;
};

const emptyForm = () => ({
  category: "",
  amount: "",
  expense_date: ymd(new Date()),
  payment_method: "",
  description: "",
});

export default function ExpensesPage() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Record<string, any>>(emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);

  async function reload() {
    setLoading(true);
    try {
      const exp = await Expenses.list();
      setExpenses(Array.isArray(exp) ? exp : []);
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't load expenses. Please try again."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reload();
  }, []);

  function openCreate() {
    setForm(emptyForm());
    setEditingId(null);
    setOpen(true);
  }

  function openEdit(row: Expense) {
    setForm({
      category: row.category,
      amount: String(row.amount ?? ""),
      expense_date: row.expense_date ? ymd(new Date(row.expense_date)) : ymd(new Date()),
      payment_method: row.payment_method ?? "",
      description: row.description ?? "",
    });
    setEditingId(row.id);
    setOpen(true);
  }

  async function submit() {
    if (!form.category) {
      toast.error("Pick a category");
      return;
    }
    if (form.amount === "" || Number(form.amount) < 0) {
      toast.error("Enter an amount.");
      return;
    }
    const payload = {
      category: form.category,
      amount: Number(form.amount),
      expense_date: form.expense_date || undefined,
      payment_method: form.payment_method?.trim() || undefined,
      description: form.description?.trim() || undefined,
    };
    try {
      if (editingId) {
        await Expenses.update(editingId, payload);
        toast.success("Expense saved");
      } else {
        await Expenses.create(payload);
        toast.success("Expense added");
      }
      setOpen(false);
      await reload();
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't save the expense. Please try again."));
    }
  }

  async function onDelete(id: string) {
    if (!confirm("Delete this expense?")) return;
    try {
      await Expenses.remove(id);
      toast.success("Deleted");
      await reload();
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't delete the expense. Please try again."));
    }
  }

  const columns: Column<Expense>[] = [
    {
      key: "expense_date",
      label: "Date",
      render: (r) => shortDate(r.expense_date),
    },
    {
      key: "category",
      label: "Category",
      render: (r) => (
        <Badge variant="muted" className="capitalize">
          {categoryLabel(r.category)}
        </Badge>
      ),
    },
    {
      key: "description",
      label: "Description",
      render: (r) => (
        <span className="text-muted-foreground">{r.description || "—"}</span>
      ),
    },
    {
      key: "payment_method",
      label: "Paid with",
      render: (r) => (r.payment_method ? humanize(r.payment_method) : "—"),
    },
    {
      key: "amount",
      label: "Amount",
      className: "text-right",
      sortable: true,
      sortValue: (r) => expenseAmount(r),
      render: (r) => (
        <span className="font-medium">{formatETB(expenseAmount(r))}</span>
      ),
    },
    {
      key: "recorded_by_name",
      label: "By",
      render: (r) => r.recorded_by_name || "—",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Expenses"
        description="Write down money you spend that is not in your expense percents."
        action={
          <Button onClick={openCreate}>
            <PlusIcon />
            New expense
          </Button>
        }
      />

      {/* Profit lives on its own page: sales minus cost percents minus these. */}
      <Link
        href="/dashboard/expenses/profit"
        className={cn(
          "flex items-center gap-4 rounded-card p-4 outline-none transition-opacity hover:opacity-90 focus-visible:ring-4 focus-visible:ring-ring sm:p-5",
          tones.mint.tile,
        )}>
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl text-white", tones.mint.bold)}>
          <TrendingUpIcon className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block font-semibold", tones.mint.ink)}>See your profit</span>
          <span className="block text-sm text-muted-foreground">
            Total sales minus your expense percents and the money you write down here.
          </span>
        </span>
        <ChevronRightIcon className={cn("size-5 shrink-0", tones.mint.ink)} />
      </Link>

      <DataTable<Expense>
        columns={columns}
        rows={expenses}
        loading={loading}
        searchKeys={["category", "description", "payment_method", "recorded_by_name"]}
        searchPlaceholder="Search expenses…"
        filters={[
          {
            key: "category",
            label: "Category",
            options: EXPENSE_CATEGORIES,
          },
        ]}
        dateFilters={[
          { key: "expense_date", label: "Date", getDate: (r) => r.expense_date },
        ]}
        rowActions={(row) => (
          <>
            <Button variant="ghost" size="icon" onClick={() => openEdit(row)}>
              <PencilIcon />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => onDelete(row.id)}>
              <Trash2Icon className="text-destructive" />
            </Button>
          </>
        )}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit expense" : "New expense"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Category</Label>
              <select
                className="h-10 rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50 w-full"
                value={form.category ?? ""}
                onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="">—</option>
                {EXPENSE_CATEGORIES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Amount (birr)</Label>
              <Input
                type="number"
                min={0}
                value={form.amount ?? ""}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Date</Label>
              <Input
                type="date"
                value={form.expense_date ?? ""}
                onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Paid with (optional)</Label>
              <Input
                value={form.payment_method ?? ""}
                placeholder="Cash, bank transfer…"
                onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Description (optional)</Label>
              <Input
                value={form.description ?? ""}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
