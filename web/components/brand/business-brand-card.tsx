"use client";

import { useState } from "react";
import { CheckIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BrandPicker } from "@/components/brand/brand-picker";
import { BusinessBrand, businessLogoSrc, type BrandInfo } from "@/lib/branding";
import { friendlyError } from "@/lib/errors";
import { ImagePrepError, LOGO_SHAPE, prepareImage } from "@/lib/image-prep";

/**
 * A business's logo and colour on its platform page. The logo saves as soon
 * as it's picked; colour changes are previewed live and saved with one button.
 */
export function BusinessBrandCard({
  businessId,
  name,
  brand,
  onChange,
}: {
  businessId: string;
  name: string;
  brand: BrandInfo;
  onChange: (brand: BrandInfo) => void;
}) {
  const [color, setColor] = useState<string | null>(brand.color);
  const [logoBusy, setLogoBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  // A saved change (or a reload) resets the working colour.
  const [savedColor, setSavedColor] = useState(brand.color);
  if (savedColor !== brand.color) {
    setSavedColor(brand.color);
    setColor(brand.color);
  }
  const dirty = color !== brand.color;

  async function uploadLogo(file: File) {
    setLogoBusy(true);
    try {
      const image = await prepareImage(file, LOGO_SHAPE);
      onChange(await BusinessBrand.putLogo(businessId, image));
      toast.success("Logo saved");
    } catch (e) {
      toast.error(e instanceof ImagePrepError ? e.message : friendlyError(e, "Couldn't upload the logo. Please try again."));
    } finally {
      setLogoBusy(false);
    }
  }

  async function removeLogo() {
    if (!confirm("Remove this business's logo? Its screens will show its initials instead.")) return;
    setLogoBusy(true);
    try {
      onChange(await BusinessBrand.removeLogo(businessId));
      toast.success("Logo removed");
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't remove the logo. Please try again."));
    } finally {
      setLogoBusy(false);
    }
  }

  async function saveColor() {
    setSaving(true);
    try {
      onChange(await BusinessBrand.setColor(businessId, color));
      toast.success("Brand colour saved");
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the colour. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <CardTitle>Brand</CardTitle>
          <CardDescription>Everyone in this business sees this logo and colour after they sign in, and so do their guests.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {dirty ? (
            <Button variant="ghost" onClick={() => setColor(brand.color)} disabled={saving}>
              Undo
            </Button>
          ) : null}
          <Button onClick={() => void saveColor()} disabled={!dirty || saving}>
            {saving ? <Loader2Icon className="animate-spin" /> : dirty ? null : <CheckIcon />}
            {saving ? "Saving…" : dirty ? "Save colour" : "Saved"}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <BrandPicker
          name={name}
          color={color}
          onColorChange={setColor}
          logoSrc={businessLogoSrc(businessId, brand)}
          onLogoFile={(f) => void uploadLogo(f)}
          onLogoRemove={() => void removeLogo()}
          logoBusy={logoBusy}
        />
      </CardContent>
    </Card>
  );
}
