"use client";

import { t } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/lib/i18n/toast";
import { CheckIcon, ImageUpIcon, Loader2Icon, SmartphoneIcon, Trash2Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { QrOrdering } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { ImagePrepError, LOGO_SHAPE, prepareImage } from "@/lib/image-prep";
import { guestLogoUrl, type QrSettings, type QrSettingsResponse } from "@/lib/qr";
import { cn } from "@/lib/utils";
import { PhonePreview } from "./PhonePreview";

const NAME_MAX = 60;
const MESSAGE_MAX = 280;

/** "Saved" tick that shows for a moment after a field saves. */
function useSavedFlash(): [string | null, (field: string) => void] {
  const [field, setField] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);
  return [
    field,
    (f) => {
      setField(f);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setField(null), 1800);
    },
  ];
}

function SavedTick({ show }: { show: boolean }) {
  return (
    <span
      aria-live="polite"
      className={cn("inline-flex items-center gap-1 text-xs font-medium text-success transition-opacity", show ? "opacity-100" : "opacity-0")}>
      {show ? (
        <>
          <CheckIcon className="size-3.5" /> Saved
        </>
      ) : null}
    </span>
  );
}

/**
 * The first thing guests see after scanning: the café's logo, its name and a
 * welcome line. Edited here with a live phone preview beside it; every change
 * reaches guests' phones straight away.
 */
export function GuestPageCard({ data, onData }: { data: QrSettingsResponse; onData: (next: QrSettingsResponse) => void }) {
  const [name, setName] = useState(data.settings.displayName);
  const [message, setMessage] = useState(data.settings.welcomeMessage);
  const [localLogo, setLocalLogo] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [saved, flashSaved] = useSavedFlash();
  const fileInput = useRef<HTMLInputElement>(null);

  // Free the in-browser preview when it's replaced or the page closes.
  useEffect(() => () => void (localLogo && URL.revokeObjectURL(localLogo)), [localLogo]);

  const token = data.cafe_qr.token;
  const logoSrc = localLogo ?? (data.logo && token ? guestLogoUrl(token, data.logo.version) : null);
  const shownName = name.trim() || data.branch.name;

  const save = async (patch: Partial<QrSettings>, field: string) => {
    try {
      const settings = await QrOrdering.update(patch);
      onData({ ...data, settings });
      flashSaved(field);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    }
  };

  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    setLogoBusy(true);
    try {
      const image = await prepareImage(file, LOGO_SHAPE);
      const logo = await QrOrdering.putLogo(image);
      setLocalLogo(URL.createObjectURL(image));
      onData({ ...data, logo });
      toast.success("Logo updated. Guests see it now.");
    } catch (e) {
      toast.error(e instanceof ImagePrepError ? e.message : friendlyError(e, "Couldn't upload the logo. Please try again."));
    } finally {
      setLogoBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const removeLogo = async () => {
    setLogoBusy(true);
    try {
      await QrOrdering.deleteLogo();
      setLocalLogo(null);
      onData({ ...data, logo: null });
      toast.success("Logo removed.");
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't remove the logo. Please try again."));
    } finally {
      setLogoBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SmartphoneIcon className="size-5 text-muted-foreground" /> Your guest page
        </CardTitle>
        <CardDescription>What guests see first when they scan your code. Changes show on their phones straight away.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div className="space-y-7">
          {/* Logo */}
          <section className="space-y-3" aria-labelledby="logo-label">
            <div className="flex items-baseline justify-between gap-2">
              <h3 id="logo-label" className="font-medium text-foreground">
                Logo
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void uploadLogo(e.dataTransfer.files?.[0]);
                }}
                disabled={logoBusy}
                aria-label={logoSrc ? "Change logo" : "Upload a logo"}
                className={cn(
                  "group relative flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-dashed transition-colors focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none",
                  logoSrc ? "border-transparent bg-card shadow-sm ring-1 ring-border" : "border-border bg-secondary/60 text-muted-foreground hover:border-primary/50",
                  dragging && "border-primary bg-highlight/50",
                )}>
                {logoSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element -- blob: previews and API URLs, shown as-is
                  <img src={logoSrc} alt="Your logo" className="size-full object-cover" />
                ) : (
                  <ImageUpIcon className="size-7" />
                )}
                {logoBusy ? (
                  <span className="absolute inset-0 flex items-center justify-center bg-background/70">
                    <Loader2Icon className="size-6 animate-spin text-primary" />
                  </span>
                ) : null}
              </button>
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={logoBusy}>
                    <ImageUpIcon /> {logoSrc ? "Change logo" : "Upload logo"}
                  </Button>
                  {logoSrc ? (
                    <Button variant="ghost" size="sm" onClick={() => void removeLogo()} disabled={logoBusy} className="text-destructive hover:text-destructive">
                      <Trash2Icon /> Remove
                    </Button>
                  ) : null}
                </div>
                <p className="text-sm text-muted-foreground">A square picture works best. You can also drop one on the circle.</p>
              </div>
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/*"
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => void uploadLogo(e.target.files?.[0])}
              />
            </div>
          </section>

          {/* Name */}
          <section className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="guest-name" className="font-medium text-foreground">
                Café name
              </label>
              <SavedTick show={saved === "name"} />
            </div>
            <Input
              id="guest-name"
              value={name}
              maxLength={NAME_MAX}
              placeholder={data.branch.name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => {
                if (name.trim() !== data.settings.displayName) void save({ displayName: name.trim() }, "name");
              }}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <p className="text-sm text-muted-foreground">{t("Shown under your logo as “Welcome to {shownName}”. Leave empty to use the branch name.", { shownName })}</p>
          </section>

          {/* Welcome message */}
          <section className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="guest-message" className="font-medium text-foreground">
                Welcome message
              </label>
              <span className="flex items-center gap-3">
                <SavedTick show={saved === "message"} />
                <span className="text-xs text-muted-foreground tabular-nums">
                  {message.length}/{MESSAGE_MAX}
                </span>
              </span>
            </div>
            <Textarea
              id="guest-message"
              value={message}
              maxLength={MESSAGE_MAX}
              rows={3}
              placeholder="Selam! Order from your table — we'll bring it right over."
              onChange={(e) => setMessage(e.target.value)}
              onBlur={() => {
                if (message !== data.settings.welcomeMessage) void save({ welcomeMessage: message }, "message");
              }}
              className="resize-none"
            />
            <p className="text-sm text-muted-foreground">One or two friendly lines under the name.</p>
          </section>
        </div>

        <div className="flex justify-center lg:justify-end">
          <PhonePreview name={shownName} message={message} logoSrc={logoSrc} />
        </div>
      </CardContent>
    </Card>
  );
}
