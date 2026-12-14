"use client";

import { t } from "@/lib/i18n";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/i18n/toast";
import { ArrowRightIcon, EyeIcon, EyeOffIcon, UsersRoundIcon } from "@/components/icons";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthSplitLayout } from "@/components/auth-split-layout";
import { login } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";

/**
 * Owner sign-in. On /login it's the platform's (NYT) page for every owner; on a
 * business's own page (/<slug>) it wears that business's look and only lets
 * its owners in. Platform admins sign in at /admin.
 */
export function OwnerSignIn({ business }: { business?: { slug: string; name: string } }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await login(username.trim(), password, business?.slug);
      toast.success("Signed in");
      router.push("/dashboard/home");
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't sign in. Please try again."));
      setLoading(false);
    }
  }

  return (
    <AuthSplitLayout
      headline={business ? <>{t("Welcome back to {name}.", { name: business.name })}</> : "Every branch, one place to look after them."}
      subline={
        business
          ? "Sign in to see today's orders, money in and every branch."
          : "Owners sign in here. Branch staff, please use the branch sign-in."
      }>
      <div className="mb-8">
        <h1 className="text-title text-foreground">Sign in</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {business ? <>{t("Use your {name} owner account.", { name: business.name })}</> : "Use your owner account."}
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="username">Username</Label>
          <Input
            id="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="e.g. abebe"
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

      {business ? (
        <>
          {/* Staff door: managers, food & drinks and finance have their own sign-in. */}
          <div className="mt-10 mb-3 flex items-center gap-3" aria-hidden>
            <span className="h-px flex-1 bg-border" />
            <span className="text-meta font-medium text-muted-foreground">Staff</span>
            <span className="h-px flex-1 bg-border" />
          </div>
          <Link
            href={`/${business.slug}/branch`}
            className="group relative flex items-center gap-4 overflow-hidden rounded-2xl bg-brand-soft p-4 pr-4 shadow-soft ring-1 ring-primary/10 transition-all duration-200 outline-none hover:-translate-y-0.5 hover:shadow-pop hover:ring-primary/30 focus-visible:ring-4 focus-visible:ring-ring">
            <span
              aria-hidden
              className="pointer-events-none absolute -top-10 -right-10 size-28 rounded-full bg-primary/[0.06] transition-transform duration-300 group-hover:scale-125"
            />
            <span className="relative grid size-12 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <UsersRoundIcon className="size-6" />
            </span>
            <span className="relative min-w-0 flex-1">
              <span className="block text-base leading-snug font-bold text-foreground">Managers, F&amp;B and finance</span>
              <span className="mt-0.5 block text-sm font-medium text-primary">Sign in here</span>
            </span>
            <span className="relative grid size-9 shrink-0 place-items-center rounded-full bg-card text-primary shadow-soft transition-transform duration-200 group-hover:translate-x-1">
              <ArrowRightIcon className="size-4" />
            </span>
          </Link>
          <p className="mt-6 text-sm text-muted-foreground">
            {t("Not {name}?", { name: business.name })}{" "}
            <Link href="/login" className="font-semibold text-primary underline-offset-4 hover:underline">
              Main sign-in
            </Link>
          </p>
        </>
      ) : (
        <p className="mt-6 text-sm text-muted-foreground">
          Branch manager or food &amp; drinks manager?{" "}
          <Link href="/branch" className="font-semibold text-primary underline-offset-4 hover:underline">
            Branch sign-in
          </Link>
        </p>
      )}
    </AuthSplitLayout>
  );
}
