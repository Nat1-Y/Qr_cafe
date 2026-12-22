"use client";

import { useCallback, useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { Loader2, PencilIcon, PlusIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ExpenseBoxes, WasLine, clock } from "@/components/cash-in/cash-in-ui";
import { CashIn, type MyExpense, type MyExpenses } from "@/lib/cash-in";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";

// The control person writes the small things he pays for (broker, nails, …).
// Two boxes and one button. Each one goes to the owner's Expenses and rings
// the owner's and the F&B manager's bell. Wrote it wrong? Tap it to fix it
// (today's only); they see what it was before.
export default function CashInExpensesPage() {
  const [what, setWhat] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [list, setList] = useState<MyExpenses | null>(null);
  const [editing, setEditing] = useState<MyExpense | null>(null);

  const load = useCallback(async () => {
    try {
      setList(await CashIn.myExpenses());
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    return () => clearTimeout(first);
  }, [load]);

  const value = amount.trim() === "" ? 0 : Number(amount);
  const ready = what.trim() !== "" && value > 0;

  async function save() {
    if (!ready) return;
    setSaving(true);
    try {
      await CashIn.addExpense({ what: what.trim(), amount: value });
      toast.success(t("Saved: {amount}", { amount: formatETB(value) }));
      setWhat("");
      setAmount("");
      await load();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader title="Expenses" description="Write each small thing you pay for. The owner sees it at once." />

      <form
        className="space-y-4 rounded-card bg-card p-5 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}>
        <ExpenseBoxes idPrefix="exp" what={what} amount={amount} onWhat={setWhat} onAmount={setAmount} />
        <Button type="submit" className="h-12 w-full text-base" disabled={!ready || saving}>
          {saving ? <Loader2 className="animate-spin" /> : <PlusIcon />}
          Save
        </Button>
      </form>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold">Today</h2>
          {list && <p className="font-semibold tabular-nums">{formatETB(list.total)}</p>}
        </div>
        {!list ? (
          <Skeleton className="h-24 rounded-card" />
        ) : list.expenses.length === 0 ? (
          <p className="rounded-card bg-muted/60 p-4 text-sm text-muted-foreground">Nothing written today.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">Wrote something wrong? Tap it to fix it.</p>
            <ul className="space-y-2">
              {list.expenses.map((x) => (
                <li key={x.id}>
                  <button
                    type="button"
                    onClick={() => setEditing(x)}
                    className="flex w-full items-center gap-3 rounded-card bg-muted/50 p-4 text-left transition-colors hover:bg-muted">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{x.what}</span>
                      <span className="block text-sm text-muted-foreground">{clock(x.at)}</span>
                      <WasLine edits={x.edits} />
                    </span>
                    <span className="font-semibold tabular-nums">{formatETB(x.amount)}</span>
                    <PencilIcon className="size-4 shrink-0 text-muted-foreground" aria-label={t("Change")} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <EditExpense expense={editing} onClose={() => setEditing(null)} onSaved={load} />
    </div>
  );
}

/** Fix one expense: the same two boxes, already filled in. */
function EditExpense({
  expense,
  onClose,
  onSaved,
}: {
  expense: MyExpense | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  return (
    <Dialog open={!!expense} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        {expense && <EditForm key={expense.id} expense={expense} onClose={onClose} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function EditForm({
  expense,
  onClose,
  onSaved,
}: {
  expense: MyExpense;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [what, setWhat] = useState(expense.what);
  const [amount, setAmount] = useState(String(expense.amount));
  const [saving, setSaving] = useState(false);
  const value = amount.trim() === "" ? 0 : Number(amount);
  const changed = what.trim() !== expense.what || value !== expense.amount;
  const ready = what.trim() !== "" && value > 0 && changed;

  async function save() {
    if (!ready) return;
    setSaving(true);
    try {
      await CashIn.updateExpense(expense.id, { what: what.trim(), amount: value });
      toast.success("Changed. The owner can see what it was before.");
      onClose();
      await onSaved();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}>
      <DialogHeader>
        <DialogTitle>Change expense</DialogTitle>
        <DialogDescription>The owner can see what it was before.</DialogDescription>
      </DialogHeader>
      <ExpenseBoxes idPrefix="edit" what={what} amount={amount} onWhat={setWhat} onAmount={setAmount} />
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" className="h-12" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" className="h-12" disabled={!ready || saving}>
          {saving && <Loader2 className="animate-spin" />}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
