"use client";
import { t } from "@/lib/i18n";
/* eslint-disable @typescript-eslint/no-explicit-any */

import React, { useEffect, useState } from "react";
import { KeyRound, Loader2 } from "@/components/icons";
import { toast } from "@/lib/i18n/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Users } from "@/lib/resources";
import { CONFIGURABLE_ROLES } from "@/lib/permissions";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

function randomPin() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

/**
 * Row action giving the owner full control over a staff account: change their
 * job (role) and give them a new 4-number PIN. Everyone signs in with a PIN;
 * there are no passwords. The reset does NOT need the old PIN (they may have
 * forgotten it) — it's authorized by the owner's branch-scoped session via
 * POST /users/:id/reset-password, which also makes the PIN their password so
 * it works on every sign-in screen. The role goes through PATCH /users/:id/role.
 */
export function ManageAccessAction({
  userId,
  userName,
  currentRole,
  onSaved,
  variant = "ghost",
}: {
  userId: string;
  userName: string;
  currentRole: string;
  onSaved: () => Promise<void> | void;
  variant?: "ghost" | "outline";
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [role, setRole] = useState(currentRole);
  const [pin, setPin] = useState("");

  // Reset the form each time the dialog opens so stale input never leaks across
  // staff rows.
  useEffect(() => {
    if (!open) return;
    setRole(currentRole);
    setPin("");
  }, [open, currentRole]);

  async function save() {
    const roleChanged = role && role !== currentRole;
    if (!roleChanged && !pin) {
      toast.error("Pick a new job or type a new PIN first.");
      return;
    }
    if (pin && !/^\d{4}$/.test(pin)) {
      toast.error("PIN must be 4 numbers.");
      return;
    }

    setSaving(true);
    try {
      if (roleChanged) await Users.changeRole(userId, role);
      if (pin) await Users.resetPassword(userId, { pin });
      toast.success(pin ? `Saved. The new PIN is ${pin}.` : "Saved");
      setOpen(false);
      await onSaved();
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  // Keep the current role selectable even if it isn't a configurable one
  // (e.g. a legacy role).
  const roles =
    currentRole && !CONFIGURABLE_ROLES.some((r) => r.value === currentRole)
      ? [{ value: currentRole, label: currentRole.replace(/_/g, " ") }, ...CONFIGURABLE_ROLES]
      : CONFIGURABLE_ROLES;

  return (
    <>
      <Button
        variant={variant}
        size="sm"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}>
        <KeyRound />
        PIN and job
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>{t("PIN and job — {userName}", { userName })}</DialogTitle>
            <DialogDescription>
              Give them a new 4-number PIN, or change their job. Leave the PIN empty to
              keep the one they have.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-1">
            <div className="space-y-2">
              <Label>New PIN</Label>
              <div className="flex gap-2">
                <Input
                  type="tel"
                  inputMode="numeric"
                  maxLength={4}
                  name="staff-new-pin"
                  autoComplete="off"
                  placeholder="0000"
                  className="w-32 text-center font-mono text-lg tracking-[0.5em]"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                />
                <Button type="button" variant="ghost" onClick={() => setPin(randomPin())}>
                  Make one for me
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Job</Label>
              <div className="flex flex-wrap gap-2">
                {roles.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => setRole(r.value)}
                    className={cn(
                      "rounded-full px-3.5 py-1.5 text-sm font-semibold capitalize transition",
                      role === r.value
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-foreground hover:bg-muted/70",
                    )}>
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
