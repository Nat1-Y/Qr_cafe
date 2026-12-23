"use client";

import React, { useState } from "react";
import { KeyRound } from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import { BackButton } from "@/components/waiter/BackButton";
import { useWaiterAuth } from "@/components/waiter/auth-context";
import { waiterServices } from "@/lib/waiter/api";
import { friendlyError } from "@/lib/errors";
import { WaiterBankAccountsCard } from "@/components/receipts/waiter-bank-accounts";
import { useWaiterReceipts } from "@/components/waiter/useWaiterReceipts";

// waiterApi rejects with an axios-shaped `{ message }` object, but a thrown
// Error is also possible — friendlyError() words either for people.
const errMessage = (e: unknown, fallback: string) => friendlyError(e, fallback);

const isValidPin = (pin: string) => /^\d{4}$/.test(pin);

/** Waiter profile: bank accounts guests may pay, and the 4-number PIN. */
export default function WaiterProfilePage() {
  const { user } = useWaiterAuth();
  // Bank accounts only when the owner uses waiter receipts.
  const { receipts } = useWaiterReceipts();

  const [saving, setSaving] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");

  async function savePin(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!currentPin) return toast.error("Enter your current PIN.");
    if (!isValidPin(newPin)) return toast.error("New PIN must be 4 numbers.");
    if (newPin !== confirmPin) return toast.error("The two new PINs don't match.");

    setSaving(true);
    try {
      await waiterServices.account.changePin(user.id, currentPin, newPin);
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      toast.success("PIN changed");
    } catch (err) {
      toast.error(errMessage(err, "Couldn't change your PIN. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-4 md:p-8">
      <BackButton />

      {receipts && <WaiterBankAccountsCard />}

      <form onSubmit={savePin} className="space-y-6 rounded-card bg-card p-6 shadow-soft sm:p-8">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="grid size-16 place-items-center rounded-full bg-warning-soft text-warning">
            <KeyRound className="size-8" />
          </span>
          <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em] text-foreground">Change PIN</h1>
          <p className="text-base text-muted-foreground">You sign in with this 4-number PIN.</p>
        </div>

        <PinField id="current_pin" label="Current PIN" value={currentPin} onChange={setCurrentPin} disabled={saving} autoComplete="current-password" />
        <PinField id="new_pin" label="New PIN" value={newPin} onChange={setNewPin} disabled={saving} autoComplete="new-password" />
        <PinField id="confirm_pin" label="Type the new PIN again" value={confirmPin} onChange={setConfirmPin} disabled={saving} autoComplete="new-password" />

        <Button type="submit" size="charge" className="h-16 w-full text-lg" disabled={saving}>
          <KeyRound className="size-6" />
          {saving ? "Saving…" : "Save PIN"}
        </Button>
      </form>
    </div>
  );
}

/** One big PIN box: 4 numbers only, shown as dots. */
function PinField({
  id,
  label,
  value,
  onChange,
  disabled,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
  autoComplete: string;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-base font-medium text-foreground">
        {label}
      </label>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        maxLength={4}
        placeholder="••••"
        autoComplete={autoComplete}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
        style={{ WebkitTextSecurity: "disc" } as React.CSSProperties}
        className="h-16 w-full rounded-2xl bg-muted px-4 text-center text-3xl font-semibold tracking-[0.5em] text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:bg-card focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-60"
      />
    </div>
  );
}
