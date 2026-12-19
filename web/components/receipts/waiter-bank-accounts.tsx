"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BanknoteIcon, Loader2Icon } from "@/components/icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { waiterServices } from "@/lib/waiter/api";
import { friendlyError } from "@/lib/errors";
import type { TransferAccounts } from "@/lib/qr";

type Key = Exclude<keyof TransferAccounts, "lists">;

const EMPTY: TransferAccounts = {
  telebirrPhone: "",
  telebirrName: "",
  cbeAccount: "",
  cbeName: "",
  boaAccount: "",
  boaName: "",
  awashAccount: "",
  awashName: "",
  dashenAccount: "",
  dashenName: "",
};

const BANKS: Array<{
  title: string;
  account: Key;
  name: Key;
  accountLabel: string;
  inputMode: "tel" | "numeric";
  placeholder: string;
}> = [
  { title: "telebirr", account: "telebirrPhone", name: "telebirrName", accountLabel: "telebirr number", inputMode: "tel", placeholder: "0911 23 45 67" },
  { title: "CBE (Commercial Bank of Ethiopia)", account: "cbeAccount", name: "cbeName", accountLabel: "Account number", inputMode: "numeric", placeholder: "1000123456789" },
  { title: "Bank of Abyssinia", account: "boaAccount", name: "boaName", accountLabel: "Account number", inputMode: "numeric", placeholder: "Digits only" },
  { title: "Awash Bank", account: "awashAccount", name: "awashName", accountLabel: "Account number", inputMode: "numeric", placeholder: "01320123458800" },
  { title: "Dashen Bank", account: "dashenAccount", name: "dashenName", accountLabel: "Account number", inputMode: "numeric", placeholder: "5173123456011" },
];

export function hasAnyAccount(a: TransferAccounts | null | undefined): boolean {
  if (!a) return false;
  return Boolean(a.telebirrPhone || a.cbeAccount || a.boaAccount || a.awashAccount || a.dashenAccount);
}

/** The waiter's own telebirr and bank accounts. The café's accounts stay on the owner's settings. */
export function WaiterBankAccountsCard() {
  const [saved, setSaved] = useState<TransferAccounts>(EMPTY);
  const [draft, setDraft] = useState<TransferAccounts>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const changed = (Object.keys(EMPTY) as Key[]).some((k) => (draft[k] ?? "") !== (saved[k] ?? ""));

  useEffect(() => {
    let live = true;
    waiterServices.receipts
      .accounts()
      .then((r) => {
        if (!live) return;
        const next = { ...EMPTY, ...(r.data?.data ?? {}) };
        setSaved(next);
        setDraft(next);
      })
      .catch((e) => live && toast.error(friendlyError(e, "Couldn't load your bank accounts.")))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await waiterServices.receipts.saveAccounts(draft);
      const next = { ...EMPTY, ...(r.data?.data ?? draft) };
      setSaved(next);
      setDraft(next);
      toast.success("Bank accounts saved");
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const field = (key: Key, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      <Input value={draft[key] ?? ""} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} disabled={loading || saving} {...props} />
    </label>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BanknoteIcon className="size-5 text-muted-foreground" /> My bank accounts
        </CardTitle>
        <CardDescription>
          Put the telebirr number and bank accounts guests may pay you on. Receipt checks accept money sent to the café
          or to you. You can&apos;t change the café&apos;s accounts.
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
                    {on ? "On" : "Off"}
                  </span>
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {field(b.account, b.accountLabel, { inputMode: b.inputMode, placeholder: b.placeholder })}
                  {field(b.name, "Name on the account", { placeholder: "As the bank shows it" })}
                </div>
              </fieldset>
            );
          })}
          <p className="text-xs text-muted-foreground">
            The name is optional but safer: receipts hide most of the account number, so the name is checked too.
          </p>
          <Button type="submit" disabled={!changed || saving || loading}>
            {saving ? <Loader2Icon className="animate-spin" /> : null} Save
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
