"use client";

import { useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LogoPicker } from "@/components/brand/logo-picker";
import { BusinessBrand, businessLogoSrc, type BrandInfo } from "@/lib/branding";
import { friendlyError } from "@/lib/errors";
import { ImagePrepError, LOGO_SHAPE, prepareImage } from "@/lib/image-prep";

/** A business's logo on its platform page. Saves as soon as it's picked. */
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
  const [logoBusy, setLogoBusy] = useState(false);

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

  return (
    <Card>
      <CardHeader>
        <CardTitle>Logo</CardTitle>
        <CardDescription>Everyone in this business sees this logo after they sign in, and so do their guests.</CardDescription>
      </CardHeader>
      <CardContent>
        <LogoPicker
          name={name}
          logoSrc={businessLogoSrc(businessId, brand)}
          onLogoFile={(f) => void uploadLogo(f)}
          onLogoRemove={() => void removeLogo()}
          logoBusy={logoBusy}
        />
      </CardContent>
    </Card>
  );
}
