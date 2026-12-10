"use client";

import { useState } from "react";
import { toast } from "sonner";
import { BanknoteIcon, Loader2Icon } from "@/components/icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QrOrdering } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import type { QrPayments, TransferAccounts } from "@/lib/qr";

/**
 * "Pay by transfer": the café's own telebirr number and CBE account. Guests
 * send the money there, attach the receipt and type the transaction number;
 * the server checks that number with telebirr or CBE before the order goes in.
 */
export function TransferAccountsCard({
  accounts,
  onSaved,
}: {
  accounts: TransferAccounts;
  onSaved: (accounts: TransferAccounts, payments: QrPayments) => void;
}) {
  const [draft, setDraft] = useState<TransferAccounts>(accounts);
  const [saving, setSaving] = useState(false);
  const changed = (Object.keys(draft) as Array<keyof TransferAccounts>).some((k) => draft[k] !== accounts[k]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await QrOrdering.updateTransferAccounts(draft);
      setDraft(r.transfer_accounts);
      onSaved(r.transfer_accounts, r.payments);
      toast.success("Saved");
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof TransferAccounts, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      <Input value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} {...props} />
    </label>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BanknoteIcon className="size-5 text-muted-foreground" /> Pay by transfer
        </CardTitle>
        <CardDescription>
          Guests send the money to your own telebirr or CBE account and attach the receipt. We check the transaction with
          telebirr or CBE before the order goes in: right account, full amount, and never used before. Leave both empty to
          turn this off.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            {field("telebirrPhone", "telebirr number", { inputMode: "tel", placeholder: "0911 23 45 67" })}
            {field("telebirrName", "Name on the telebirr account", { placeholder: "As telebirr shows it" })}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {field("cbeAccount", "CBE account number", { inputMode: "numeric", placeholder: "1000123456789" })}
            {field("cbeName", "Name on the CBE account", { placeholder: "As CBE shows it" })}
          </div>
          <p className="text-xs text-muted-foreground">
            The name is optional but safer: receipts hide most of the account number, so the name is checked too.
          </p>
          <Button type="submit" disabled={!changed || saving}>
            {saving ? <Loader2Icon className="animate-spin" /> : null} Save
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
