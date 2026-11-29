"use client";

import { useState } from "react";
import { EyeIcon, EyeOffIcon, KeyRoundIcon, Loader2Icon } from "@/components/icons";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiFetch } from "@/lib/api";
import { friendlyError } from "@/lib/errors";

const MIN_LENGTH = 8;

/**
 * Platform admin only: set a new password for a business's owner account, for
 * when the owner has forgotten theirs. Uses POST /platform/users/:id/reset-password,
 * which records the change in the audit trail (never the password itself).
 */
export function OwnerPasswordCard({
  owner,
}: {
  owner: { id: string; username: string | null; name: string } | null;
}) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);

  const tooShort = password.length > 0 && password.length < MIN_LENGTH;
  const mismatch = confirmPassword.length > 0 && confirmPassword !== password;
  const ready = password.length >= MIN_LENGTH && confirmPassword === password;
  const ownerLabel = owner ? owner.username ?? owner.name : "";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!owner || !ready) return;
    setSaving(true);
    try {
      await apiFetch(`/platform/users/${owner.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      toast.success(`New password set for ${ownerLabel}. Send it to them.`);
      setPassword("");
      setConfirmPassword("");
      setShow(false);
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't change the password. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Owner password</CardTitle>
        <CardDescription>
          {owner ? (
            <>
              Set a new password for <span className="font-medium text-foreground">{ownerLabel}</span> if they forgot theirs. Their old password stops
              working straight away.
            </>
          ) : (
            "This business has no owner account yet."
          )}
        </CardDescription>
      </CardHeader>
      {owner && (
        <CardContent>
          <form onSubmit={save} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="owner-new-password" className="text-sm font-medium">
                  New password
                </label>
                <div className="relative">
                  <Input
                    id="owner-new-password"
                    type={show ? "text" : "password"}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShow((s) => !s)}
                    aria-label={show ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground">
                    {show ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="owner-confirm-password" className="text-sm font-medium">
                  Type it again
                </label>
                <Input
                  id="owner-confirm-password"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={tooShort || mismatch ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                {tooShort
                  ? `Use at least ${MIN_LENGTH} characters.`
                  : mismatch
                    ? "The two passwords don't match."
                    : `At least ${MIN_LENGTH} characters.`}
              </p>
              <Button type="submit" size="sm" disabled={!ready || saving}>
                {saving ? <Loader2Icon className="animate-spin" /> : <KeyRoundIcon />}
                Change password
              </Button>
            </div>
          </form>
        </CardContent>
      )}
    </Card>
  );
}
