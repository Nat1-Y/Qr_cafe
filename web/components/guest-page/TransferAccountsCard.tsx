"use client";

import { useState } from "react";
import { toast } from "@/lib/i18n/toast";
import { BanknoteIcon, Loader2Icon } from "@/components/icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QrOrdering } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import type { QrPayments, TransferAccounts } from "@/lib/qr";

type Key = keyof TransferAccounts;

/** Every bank or wallet guests can pay the café with, in the order guests see them. */
const BANKS: Array<{
  title: string;
  account: Key;
  name: Key;
  accountLabel: string;
  inputMode: "tel" | "numeric";
  placeholder: string;
  note?: string;
}> = [
  { title: "telebirr", account: "telebirrPhone", name: "telebirrName", accountLabel: "telebirr number", inputMode: "tel", placeholder: "0911 23 45 67" },
  { title: "CBE (Commercial Bank of Ethiopia)", account: "cbeAccount", name: "cbeName", accountLabel: "Account number", inputMode: "numeric", placeholder: "1000123456789" },
  {
    title: "Bank of Abyssinia",
    account: "boaAccount",
    name: "boaName",
    accountLabel: "Account number",
    inputMode: "numeric",
    placeholder: "Digits only",
    note: "New: try one real payment before relying on it.",
  },
  {
    title: "Awash Bank",
    account: "awashAccount",
    name: "awashName",
    accountLabel: "Account number",
    inputMode: "numeric",
    placeholder: "01320123458800",
    note: "New: try one real payment before relying on it. Awash receipts for money sent to your CBE account are accepted too.",
  },
  {
    title: "Dashen Bank",
    account: "dashenAccount",
    name: "dashenName",
    accountLabel: "Account number",
    inputMode: "numeric",
    placeholder: "5173123456011",
    note: "New: try one real payment before relying on it. Dashen receipts for money sent to your CBE account are accepted too.",
  },
];

/**
 * "Pay by transfer": the café's own accounts. Guests send the money to one of
 * them and attach the receipt; the server checks the transaction with the bank
 * before the order goes in.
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
  const changed = (Object.keys(draft) as Key[]).some((k) => (draft[k] ?? "") !== (accounts[k] ?? ""));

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

  const field = (key: Key, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      <Input value={draft[key] ?? ""} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} {...props} />
    </label>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BanknoteIcon className="size-5 text-muted-foreground" /> Pay by transfer
        </CardTitle>
        <CardDescription>
          Guests see your accounts, send the money and attach the receipt. We check the transaction with the bank before
          the order goes in: right account, full amount, and never used before. Fill in the banks you take; leave a bank
          empty to hide it from guests. Guests who can&apos;t pay this way can call a waiter.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-4">
          {BANKS.map((b) => {
            const on = Boolean((draft[b.account] ?? "").trim());
            return (
              <fieldset key={b.account} className="rounded-xl border p-4">
                <legend className="flex items-center gap-2 px-1 text-sm font-semibold">
                  {b.title}
                  <span
                    className={
                      on
                        ? "rounded-full bg-success/10 px-2 py-0.5 text-xs font-medium text-success"
                        : "rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
                    }>
                    {on ? "Guests can pay" : "Off"}
                  </span>
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {field(b.account, b.accountLabel, { inputMode: b.inputMode, placeholder: b.placeholder })}
                  {field(b.name, "Name on the account", { placeholder: "As the bank shows it" })}
                </div>
                {b.note && <p className="mt-2 text-xs text-muted-foreground">{b.note}</p>}
              </fieldset>
            );
          })}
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
