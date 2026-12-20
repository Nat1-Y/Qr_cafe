"use client";

import { useState } from "react";
import { toast } from "@/lib/i18n/toast";
import { BanknoteIcon, Loader2Icon, PlusIcon, Trash2Icon } from "@/components/icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QrOrdering } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import type { NamedAccount, QrPayments, TransferAccounts } from "@/lib/qr";
import type { TransferMethod } from "@/lib/customer/api";

type Lists = NonNullable<TransferAccounts["lists"]>;

const EMPTY_ROW: NamedAccount = { account: "", name: "" };

/** Every bank or wallet guests can pay the café with, in the order guests see them. */
const BANKS: Array<{
  id: TransferMethod;
  title: string;
  accountLabel: string;
  inputMode: "tel" | "numeric";
  placeholder: string;
  note?: string;
}> = [
  { id: "telebirr", title: "telebirr", accountLabel: "telebirr number", inputMode: "tel", placeholder: "0911 23 45 67" },
  { id: "cbe", title: "CBE (Commercial Bank of Ethiopia)", accountLabel: "Account number", inputMode: "numeric", placeholder: "1000123456789" },
  {
    id: "boa",
    title: "Bank of Abyssinia",
    accountLabel: "Account number",
    inputMode: "numeric",
    placeholder: "Digits only",
    note: "New: try one real payment before relying on it.",
  },
  {
    id: "awash",
    title: "Awash Bank",
    accountLabel: "Account number",
    inputMode: "numeric",
    placeholder: "01320123458800",
    note: "New: try one real payment before relying on it. Awash receipts for money sent to your CBE account are accepted too.",
  },
  {
    id: "dashen",
    title: "Dashen Bank",
    accountLabel: "Account number",
    inputMode: "numeric",
    placeholder: "5173123456011",
    note: "New: try one real payment before relying on it. Dashen receipts for money sent to your CBE account are accepted too.",
  },
];

function listsFrom(accounts: TransferAccounts): Lists {
  const one = (account: string, name: string): NamedAccount[] => (account ? [{ account, name }] : [EMPTY_ROW]);
  return {
    telebirr: accounts.lists?.telebirr?.length ? accounts.lists.telebirr : one(accounts.telebirrPhone, accounts.telebirrName),
    cbe: accounts.lists?.cbe?.length ? accounts.lists.cbe : one(accounts.cbeAccount, accounts.cbeName),
    boa: accounts.lists?.boa?.length ? accounts.lists.boa : one(accounts.boaAccount, accounts.boaName),
    awash: accounts.lists?.awash?.length ? accounts.lists.awash : one(accounts.awashAccount, accounts.awashName),
    dashen: accounts.lists?.dashen?.length ? accounts.lists.dashen : one(accounts.dashenAccount, accounts.dashenName),
  };
}

function sameLists(a: Lists, b: Lists): boolean {
  return (Object.keys(a) as TransferMethod[]).every(
    (k) => a[k].length === b[k].length && a[k].every((row, i) => row.account === b[k][i].account && row.name === b[k][i].name),
  );
}

/**
 * "Pay by transfer": the café's own accounts. Guests send the money to one of
 * them and attach the receipt; the server checks the transaction with the bank
 * before the order goes in. A bank can have more than one account.
 */
export function TransferAccountsCard({
  accounts,
  onSaved,
}: {
  accounts: TransferAccounts;
  onSaved: (accounts: TransferAccounts, payments: QrPayments) => void;
}) {
  const saved = listsFrom(accounts);
  const [draft, setDraft] = useState<Lists>(saved);
  const [saving, setSaving] = useState(false);
  const changed = !sameLists(draft, saved);

  const setBank = (id: TransferMethod, rows: NamedAccount[]) => setDraft({ ...draft, [id]: rows });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await QrOrdering.updateTransferAccounts({ lists: draft });
      setDraft(listsFrom(r.transfer_accounts));
      onSaved(r.transfer_accounts, r.payments);
      toast.success("Saved");
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BanknoteIcon className="size-5 text-muted-foreground" /> Pay by transfer
        </CardTitle>
        <CardDescription>
          Guests see your accounts, send the money and attach the receipt. We check the transaction with the bank before
          the order goes in: right account, full amount, and never used before. A bank can have more than one account,
          each with its own name. Leave a bank empty to hide it from guests. Guests who can&apos;t pay this way can call a
          waiter.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-4">
          {BANKS.map((b) => {
            const rows = draft[b.id];
            const on = rows.some((r) => r.account.trim());
            return (
              <fieldset key={b.id} className="rounded-xl border p-4">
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
                <div className="space-y-3">
                  {rows.map((row, i) => (
                    <div key={`${b.id}-${i}`} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                      <label className="block space-y-1.5">
                        <span className="text-sm font-medium">{b.accountLabel}</span>
                        <Input
                          value={row.account}
                          inputMode={b.inputMode}
                          placeholder={b.placeholder}
                          onChange={(e) =>
                            setBank(
                              b.id,
                              rows.map((r, j) => (j === i ? { ...r, account: e.target.value } : r)),
                            )
                          }
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-sm font-medium">Name on the account</span>
                        <Input
                          value={row.name}
                          placeholder="As the bank shows it"
                          onChange={(e) =>
                            setBank(
                              b.id,
                              rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)),
                            )
                          }
                        />
                      </label>
                      <div className="flex items-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={rows.length === 1 && !row.account && !row.name}
                          onClick={() => setBank(b.id, rows.length === 1 ? [EMPTY_ROW] : rows.filter((_, j) => j !== i))}
                          aria-label={`Remove this ${b.title} account`}>
                          <Trash2Icon />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
                {b.note && <p className="mt-2 text-xs text-muted-foreground">{b.note}</p>}
                {rows.length < 8 && (
                  <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setBank(b.id, [...rows, EMPTY_ROW])}>
                    <PlusIcon /> Add another {b.id === "telebirr" ? "telebirr number" : "account"}
                  </Button>
                )}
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
