"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeftIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BrandPicker } from "@/components/brand/brand-picker";
import { apiFetch } from "@/lib/api";
import { BusinessBrand } from "@/lib/branding";
import { friendlyError } from "@/lib/errors";
import { ImagePrepError, LOGO_SHAPE, prepareImage } from "@/lib/image-prep";
import { isBusinessSlug, slugify } from "@/lib/business-link";
import { useWebHost } from "@/components/brand/business-link-card";

function Field({ label, hint, ...props }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block space-y-2">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <Input {...props} />
      {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

export default function NewBusinessPage() {
  const router = useRouter();
  const [saving, setSaving] = useState<null | "business" | "logo">(null);
  const [form, setForm] = useState({
    name: "",
    plan: "standard",
    max_branches: "",
    owner_name: "",
    username: "",
    password: "",
  });
  // Brand: chosen now, saved right after the business is created.
  const [color, setColor] = useState<string | null>(null);
  const [logo, setLogo] = useState<{ blob: Blob; url: string } | null>(null);
  const [preparing, setPreparing] = useState(false);
  // The business's own sign-in address: follows the name until edited by hand.
  const [slugEdited, setSlugEdited] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const slug = slugTouched ? slugify(slugEdited) : slugify(form.name);
  const slugOk = !slug || isBusinessSlug(slug);
  const host = useWebHost();

  useEffect(() => () => (logo ? URL.revokeObjectURL(logo.url) : undefined), [logo]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function pickLogo(file: File) {
    setPreparing(true);
    try {
      const blob = await prepareImage(file, LOGO_SHAPE);
      setLogo({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      toast.error(e instanceof ImagePrepError ? e.message : "That picture couldn't be used. Try another one.");
    } finally {
      setPreparing(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving("business");
    let createdId: string | null = null;
    try {
      const created = await apiFetch<{ id: string }>("/platform/businesses", {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          plan: form.plan,
          max_branches: form.max_branches ? Number(form.max_branches) : null,
          // Empty = the system picks one from the name (e.g. an Amharic-only name).
          ...(slug ? { slug } : {}),
          brand_color: color,
          owner: {
            name: form.owner_name || form.username,
            username: form.username,
            password: form.password,
          },
        }),
      });
      createdId = created.id;
      if (logo) {
        setSaving("logo");
        try {
          await BusinessBrand.putLogo(created.id, logo.blob);
        } catch (err) {
          toast.warning(friendlyError(err, "The business was added, but the logo didn't upload. Add it again on the next page."));
        }
      }
      toast.success("Business added");
      router.push(`/dashboard/businesses/${created.id}`);
    } catch (err) {
      if (!createdId) toast.error(friendlyError(err, "Couldn't add the business. Please try again."));
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/dashboard/businesses" aria-label="Back to businesses">
            <ArrowLeftIcon />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">New business</h1>
          <p className="text-sm text-muted-foreground">Three short parts: the business, who runs it, and how it looks.</p>
        </div>
      </div>

      <form onSubmit={onSubmit} className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Business</CardTitle>
              <CardDescription>The owner&apos;s company and its package.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Business name" value={form.name} onChange={set("name")} placeholder="Example: Tomoca Bole" required />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <label htmlFor="biz-slug" className="text-sm font-medium text-foreground">
                  Sign-in link
                </label>
                <div className="flex h-10 items-center rounded-field bg-muted/60 pl-3.5 text-sm text-muted-foreground ring-1 ring-input focus-within:ring-2 focus-within:ring-ring">
                  <span className="shrink-0 select-none">{host}/</span>
                  <input
                    id="biz-slug"
                    value={slugTouched ? slugEdited : slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setSlugEdited(e.target.value);
                    }}
                    placeholder="tomoca-bole"
                    autoComplete="off"
                    className="h-full min-w-0 flex-1 bg-transparent pr-3 font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground/70"
                  />
                </div>
                <span className={slugOk ? "block text-xs text-muted-foreground" : "block text-xs text-destructive"}>
                  {slugOk
                    ? "The owner's own sign-in page, in this business's logo and colours. Made from the name; you can change it."
                    : "Use letters, numbers and dashes, like tomoca-bole. Some words are used by the system."}
                </span>
              </div>
              <Field label="Package" value={form.plan} onChange={set("plan")} placeholder="standard" />
              <Field
                label="Branch limit"
                hint="Leave empty for no limit."
                type="number"
                min={1}
                value={form.max_branches}
                onChange={set("max_branches")}
                placeholder="3"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Owner account</CardTitle>
              <CardDescription>The first person who can sign in and run this business.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Full name" value={form.owner_name} onChange={set("owner_name")} placeholder="Example: Abel Tesfaye" />
              </div>
              <Field label="Username" value={form.username} onChange={set("username")} placeholder="sara" autoComplete="off" required />
              <Field label="Password" type="password" value={form.password} onChange={set("password")} placeholder="••••••••" autoComplete="new-password" required />
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Brand</CardTitle>
            <CardDescription>
              Once this business signs in, every screen wears its logo and colour: staff screens, the guest menu and table cards. You can skip this and add it later.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <BrandPicker
              name={form.name}
              color={color}
              onColorChange={setColor}
              logoSrc={logo?.url ?? null}
              onLogoFile={(f) => void pickLogo(f)}
              onLogoRemove={() => setLogo(null)}
              logoBusy={preparing}
            />
          </CardContent>
        </Card>

        {/* Stays in reach while scrolling; the fade itself lets clicks through. */}
        <div className="pointer-events-none sticky bottom-0 z-10 -mx-4 flex justify-end gap-3 bg-gradient-to-t from-background from-40% to-transparent px-4 pt-8 pb-4 md:-mx-10 md:px-10 [&>*]:pointer-events-auto">
          <Button type="button" variant="ghost" asChild>
            <Link href="/dashboard/businesses">Cancel</Link>
          </Button>
          <Button type="submit" size="lg" disabled={!!saving || preparing || !slugOk}>
            {saving ? <Loader2Icon className="animate-spin" /> : null}
            {saving === "business" ? "Adding…" : saving === "logo" ? "Saving the logo…" : "Add business"}
          </Button>
        </div>
      </form>
    </div>
  );
}
