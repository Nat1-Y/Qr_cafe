"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import React, { useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";
import { ArrowLeft, Loader2, Save, KeyRound } from "@/components/icons";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCashierAuth } from "@/components/cashier/auth-context";
import { cashierServices } from "@/lib/cashier/api";
import { friendlyError } from "@/lib/errors";

export default function CashierProfilePage() {
  const { user } = useCashierAuth();

  const [fullName, setFullName] = useState(user?.full_name || "");
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const saveProfile = async () => {
    if (!user?.id) return;
    const name = fullName.trim();
    if (!name) {
      toast.error("Enter your full name.");
      return;
    }
    setSavingProfile(true);
    try {
      await cashierServices.account.updateProfile(user.id, { full_name: name });
      try {
        const raw = localStorage.getItem("cp_user");
        if (raw) {
          const u = JSON.parse(raw);
          localStorage.setItem("cp_user", JSON.stringify({ ...u, full_name: name }));
        }
      } catch {
        /* ignore cache write errors */
      }
      toast.success("Profile saved");
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't save your profile. Please try again."));
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async () => {
    if (!user?.id) return;
    if (!currentPassword || !newPassword) {
      toast.error("Enter your current password and a new password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("The two new passwords don't match.");
      return;
    }
    setSavingPassword(true);
    try {
      await cashierServices.account.changePassword(user.id, currentPassword, newPassword);
      toast.success("Password changed");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (e: any) {
      toast.error(friendlyError(e, "Couldn't change your password. Please try again."));
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-4 md:p-8">
      <PageHeader
        title="My profile"
        description="Your name, contact details and password."
        action={
          <Button variant="outline" asChild>
            <Link href="/cashier">
              <ArrowLeft />
              Till
            </Link>
          </Button>
        }
      />

      {/* Account */}
      <Card>
        <CardHeader className="pb-3 border-b">
          <CardTitle>Account</CardTitle>
          <CardDescription>Your sign-in details</CardDescription>
        </CardHeader>
        <CardContent className="pt-6 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="username">Username</Label>
            <Input id="username" value={user?.username || ""} disabled />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="full-name">Full name</Label>
            <Input
              id="full-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              disabled={savingProfile}
              placeholder="Your name"
            />
          </div>
          <Button onClick={saveProfile} disabled={savingProfile}>
            {savingProfile ? <Loader2 className="animate-spin" /> : <Save />}
            Save changes
          </Button>
        </CardContent>
      </Card>

      {/* Password */}
      <Card>
        <CardHeader className="pb-3 border-b">
          <CardTitle>Change password</CardTitle>
          <CardDescription>Change the password you sign in with</CardDescription>
        </CardHeader>
        <CardContent className="pt-6 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="current-password">Current password</Label>
            <Input
              id="current-password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={savingPassword}
              autoComplete="current-password"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-password">New password</Label>
            <Input
              id="new-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={savingPassword}
              autoComplete="new-password"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirm-password">Type the new password again</Label>
            <Input
              id="confirm-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={savingPassword}
              autoComplete="new-password"
            />
          </div>
          <Button onClick={savePassword} disabled={savingPassword}>
            {savingPassword ? <Loader2 className="animate-spin" /> : <KeyRound />}
            Save password
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
