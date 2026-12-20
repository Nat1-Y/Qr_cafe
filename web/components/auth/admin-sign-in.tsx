"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/i18n/toast";
import { EyeIcon, EyeOffIcon, ShieldCheckIcon } from "@/components/icons";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthSplitLayout } from "@/components/auth-split-layout";
import { adminLogin } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";

/**
 * The platform admin's own sign-in (/admin), with username and password.
 * Not linked from anywhere: only the platform team uses it.
 */
export function AdminSignIn() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await adminLogin(username.trim(), password);
      toast.success("Signed in");
      router.push("/dashboard/overview");
      return;
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't sign in. Please try again."));
    }
    setLoading(false);
  }

  return (
    <AuthSplitLayout
      headline="Platform admin"
      subline="For the NYT team only. Business owners and staff, please use your business's own sign-in page.">
      <div className="mb-8">
        <span className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1 text-meta font-semibold text-primary">
          <ShieldCheckIcon className="size-3.5" />
          Platform admin
        </span>
        <h1 className="text-title text-foreground">Sign in</h1>
        <p className="mt-1 text-sm text-muted-foreground">Use your platform admin account.</p>
      </div>

      <form onSubmit={onSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="username">Username</Label>
          <Input
            id="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            className="h-11"
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              className="h-11 pr-12"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute top-1/2 right-1.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label={showPassword ? "Hide password" : "Show password"}
              tabIndex={-1}>
              {showPassword ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
            </button>
          </div>
        </div>
        <Button type="submit" size="charge" className="w-full" disabled={loading}>
          {loading ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthSplitLayout>
  );
}
