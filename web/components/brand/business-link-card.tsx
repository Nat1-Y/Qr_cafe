"use client";

import { t } from "@/lib/i18n";
import { useState, useSyncExternalStore } from "react";
import { CheckIcon, CopyIcon, ExternalLinkIcon, Loader2Icon, PencilIcon } from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";
import { businessLinkUrl, isBusinessSlug, slugify, webBaseUrl } from "@/lib/business-link";
import { friendlyError } from "@/lib/errors";
import { useTenantBrand } from "@/components/brand/tenant-brand";

/** This web app's address without "https://", e.g. "qrcafe.fikrekunspagna22.com" (empty while server-rendering). */
export function useWebHost(): string {
  return useSyncExternalStore(
    () => () => {},
    () => webBaseUrl().replace(/^https?:\/\//, ""),
    () => "",
  );
}

/** Copy a link, with a moment of "Copied". */
export function CopyLinkButton({ url, label = "Copy link" }: { url: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          toast.error("Couldn't copy. Select the link and copy it instead.");
        }
      }}>
      {copied ? <CheckIcon /> : <CopyIcon />}
      {copied ? "Copied" : label}
    </Button>
  );
}

/**
 * The business's own sign-in page: the address to send its owner, and its
 * short name (the last part of the address), which can be changed here.
 */
export function BusinessLinkCard({
  businessId,
  slug,
  onChange,
}: {
  businessId: string;
  slug: string;
  onChange: (slug: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(slug);
  const [saving, setSaving] = useState(false);
  const host = useWebHost();
  const url = businessLinkUrl(slug);
  const clean = slugify(draft);
  const valid = isBusinessSlug(clean);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || clean === slug) {
      setEditing(false);
      return;
    }
    if (!confirm(`Change the link to ${businessLinkUrl(clean)}? The old link stops working, so send the owner the new one.`)) return;
    setSaving(true);
    try {
      const updated = await apiFetch<{ slug: string }>(`/platform/businesses/${businessId}`, {
        method: "PATCH",
        body: JSON.stringify({ slug: clean }),
      });
      onChange(updated.slug);
      setEditing(false);
      toast.success("Link changed");
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't change the link. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sign-in link</CardTitle>
        <CardDescription>
          The owner&apos;s own sign-in page, in this business&apos;s logo and colours. Only its owners can sign in there. Send it to them to bookmark or add to
          their home screen.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {editing ? (
          <form onSubmit={save} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-10 min-w-0 flex-1 items-center rounded-field bg-muted/60 pl-3.5 text-sm text-muted-foreground ring-1 ring-input focus-within:ring-2 focus-within:ring-ring">
                <span className="shrink-0 select-none">{host}/</span>
                <input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-label="Short name"
                  className="h-full min-w-0 flex-1 bg-transparent pr-3 font-medium text-foreground outline-none"
                />
              </div>
              <Button type="submit" size="sm" disabled={!valid || saving}>
                {saving ? <Loader2Icon className="animate-spin" /> : null} Save
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraft(slug);
                  setEditing(false);
                }}>
                Cancel
              </Button>
            </div>
            <p className={valid || !draft ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>
              {valid ? <>{t("Letters, numbers and dashes. It will be: {businessLinkUrl}", { businessLinkUrl: businessLinkUrl(clean) })}</> : "Use letters, numbers and dashes, like tomoca-bole."}
            </p>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/${slug}`}
              target="_blank"
              rel="noreferrer"
              className="min-w-0 flex-1 truncate rounded-field bg-muted/60 px-3.5 py-2.5 text-sm font-medium text-foreground hover:bg-muted">
              {host ? `${host}/${slug}` : `/${slug}`}
            </a>
            <CopyLinkButton url={url} />
            <Button variant="ghost" size="sm" asChild>
              <a href={`/${slug}`} target="_blank" rel="noreferrer">
                <ExternalLinkIcon /> Open
              </a>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(slug);
                setEditing(true);
              }}>
              <PencilIcon /> Change
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** On an owner's profile: their business's own sign-in page, to bookmark or share with co-owners. */
export function OwnerLinkCard({ role }: { role?: string | null }) {
  const tenant = useTenantBrand();
  const host = useWebHost();
  if (!tenant?.slug || (role !== "owner" && role !== "business_admin")) return null;
  const slug = tenant.slug;
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Your sign-in page</CardTitle>
        <CardDescription>{t("{name}'s own sign-in page, in your logo and colours. Bookmark it, or open it on your phone and add it to the home screen.", { name: tenant.name })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        <a
          href={`/${slug}`}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 flex-1 truncate rounded-field bg-muted/60 px-3.5 py-2.5 text-sm font-medium text-foreground hover:bg-muted">
          {host ? `${host}/${slug}` : `/${slug}`}
        </a>
        <CopyLinkButton url={businessLinkUrl(slug)} />
      </CardContent>
    </Card>
  );
}
