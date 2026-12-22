"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useState } from "react";
import { toast } from "@/lib/i18n/toast";
import { Loader2 } from "@/components/icons";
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
import { usesSignInQr } from "@/lib/person";
import { SignInQrDialog } from "@/components/staff/sign-in-qr";
import { SectionPicker, useMenuSections, type SectionValue } from "@/components/staff/section-picker";
import { StorePicker, useStores } from "@/components/staff/store-picker";
import { ALL_STOREKEEPER_PAGES, StorekeeperPagePicker } from "@/components/staff/storekeeper-pages";
import type { StorekeeperPage } from "@/lib/shared/role-rules";

/** The roles most places use, shown first in the role picker. */
const COMMON_ROLES = ["cafe_waiter", "cashier", "kitchen_staff", "barista", "admin"];

export const ROLE_CHOICES = [
  ...COMMON_ROLES.map((v) => CONFIGURABLE_ROLES.find((r) => r.value === v)).filter(
    (r): r is (typeof CONFIGURABLE_ROLES)[number] => !!r,
  ),
  ...CONFIGURABLE_ROLES.filter((r) => !COMMON_ROLES.includes(r.value)),
];

/** A sign-in name made from the full name: "Abebe Kebede" → "abebe". */
function signInNameFrom(fullName: string) {
  const first = fullName.trim().split(/\s+/)[0] ?? "";
  return first.toLowerCase().replace(/[^a-z0-9ሀ-፿]/g, "");
}

function randomPin() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export type StaffRow = {
  id: string;
  name?: string | null;
  full_name?: string | null;
  username: string | null;
  phone?: string | null;
  role: string;
  is_active: boolean;
};

/**
 * Add a staff member, or change their name and phone. Everyone signs in with
 * a 4-number PIN; there is no password to pick.
 */
export function StaffFormDialog({
  open,
  onOpenChange,
  editing,
  defaultRole = "cafe_waiter",
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The person to edit, or null to add someone new. */
  editing: StaffRow | null;
  defaultRole?: string;
  onSaved: () => Promise<void> | void;
}) {
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [role, setRole] = useState(defaultRole);
  const [pin, setPin] = useState("");
  const [phone, setPhone] = useState("");
  const [storeIds, setStoreIds] = useState<string[]>([]);
  const [keeperPages, setKeeperPages] = useState<StorekeeperPage[]>(ALL_STOREKEEPER_PAGES);
  const [saving, setSaving] = useState(false);
  // Someone just added who signs in on the staff page: show their QR code next.
  const [added, setAdded] = useState<{ id: string; name: string } | null>(null);
  // A new storekeeper picks the stores they work in.
  const pickStores = !editing && role === "storekeeper";
  const stores = useStores(open && pickStores);
  // A new cashier picks the menu sections they take payment for, or all of them.
  const pickSections = !editing && role === "cashier";
  const sections = useMenuSections(open && pickSections);
  const [cashierSections, setCashierSections] = useState<SectionValue>(null);

  useEffect(() => {
    if (!open) return;
    setFullName(editing?.full_name || editing?.name || "");
    setUsername(editing?.username || "");
    setUsernameTouched(!!editing);
    setRole(
      editing?.role ||
        (ROLE_CHOICES.some((r) => r.value === defaultRole) ? defaultRole : "cafe_waiter"),
    );
    setPin("");
    setPhone(editing?.phone || "");
    setStoreIds([]);
    setKeeperPages(ALL_STOREKEEPER_PAGES);
    setCashierSections(null);
  }, [open, editing, defaultRole]);

  async function save() {
    const name = fullName.trim();
    const signIn = username.trim();
    if (!name) return toast.error("Enter their name.");
    if (!signIn) return toast.error("Enter a sign-in name.");
    if (!editing && !/^\d{4}$/.test(pin)) return toast.error("PIN must be 4 numbers.");
    if (pickStores && stores && stores.length > 0 && storeIds.length === 0)
      return toast.error("Pick at least one store.");
    if (pickStores && keeperPages.length === 0) return toast.error("Pick at least one page.");
    if (pickSections && cashierSections === null)
      return toast.error("Pick a section, or tap All sections.");

    setSaving(true);
    try {
      if (editing) {
        await Users.update(editing.id, { full_name: name, username: signIn, phone: phone.trim() });
        toast.success("Saved");
      } else {
        const res = await Users.create({
          full_name: name,
          username: signIn,
          role,
          pin,
          phone: phone.trim() || undefined,
          ...(pickSections ? { cashier_departments: cashierSections ?? [] } : {}),
          ...(pickStores ? { storekeeper_pages: keeperPages } : {}),
        });
        const newId: string | undefined = res?.data?.user?.id;
        if (pickStores && newId && storeIds.length > 0) await Users.setStores(newId, storeIds);
        toast.success(`${name} added. Their PIN is ${pin}.`);
        if (newId && usesSignInQr(role)) setAdded({ id: newId, name });
      }
      onOpenChange(false);
      await onSaved();
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
    {added ? (
      <SignInQrDialog userId={added.id} userName={added.name} open onOpenChange={(o) => !o && setAdded(null)} />
    ) : null}
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? "Edit staff" : "Add staff"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Change their name or phone. To change the role or PIN, use “PIN and role”."
              : "They sign in with their name and a 4-number PIN."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input
              autoFocus
              autoComplete="off"
              placeholder="For example Abebe Kebede"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                if (!usernameTouched) setUsername(signInNameFrom(e.target.value));
              }}
            />
          </div>

          {!editing && (
            <div className="space-y-2">
              <Label>Job</Label>
              <div className="flex flex-wrap gap-2">
                {ROLE_CHOICES.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => setRole(r.value)}
                    className={cn(
                      "rounded-full px-3.5 py-1.5 text-sm font-semibold transition",
                      role === r.value
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-foreground hover:bg-muted/70",
                    )}>
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {pickStores && (
            <div className="space-y-2">
              <Label>Stores</Label>
              <p className="text-xs text-muted-foreground">Tap one or more. They will see only these stores.</p>
              <StorePicker stores={stores} value={storeIds} onChange={setStoreIds} />
            </div>
          )}

          {pickStores && (
            <div className="space-y-2">
              <Label>Pages</Label>
              <p className="text-xs text-muted-foreground">Tap the pages they need. They will see only these.</p>
              <StorekeeperPagePicker value={keeperPages} onChange={setKeeperPages} />
            </div>
          )}

          {pickSections && (
            <div className="space-y-2">
              <Label>Sections</Label>
              <p className="text-xs text-muted-foreground">
                Tap one or more. They will see and take payment for only these sections.
              </p>
              <SectionPicker sections={sections} value={cashierSections} onChange={setCashierSections} />
            </div>
          )}

          {!editing && (
            <div className="space-y-2">
              <Label>4-number PIN</Label>
              <div className="flex gap-2">
                <Input
                  type="tel"
                  inputMode="numeric"
                  maxLength={4}
                  autoComplete="off"
                  name="staff-new-pin"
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
          )}

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Sign-in name</Label>
              <Input
                autoComplete="off"
                value={username}
                onChange={(e) => {
                  setUsernameTouched(true);
                  setUsername(e.target.value.replace(/\s/g, ""));
                }}
              />
            </div>
            <div className="space-y-2">
              <Label>Phone (optional)</Label>
              <Input
                type="tel"
                autoComplete="off"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : null}
            {editing ? "Save" : "Add"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
