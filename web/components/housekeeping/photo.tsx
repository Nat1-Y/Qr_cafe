"use client";

import { t } from "@/lib/i18n";
import { useEffect, useId, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { CameraIcon, ImageUpIcon, Loader2, XIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ImagePrepError, prepareImage } from "@/lib/image-prep";
import { Housekeeping } from "@/lib/resources";
import { cn } from "@/lib/utils";

// Photos for cleaning problems: taking one, and showing a saved one.

/** Small enough to send on phone data, big enough to see the dirt. */
const SHAPE = { kind: "receipt", maxSide: 1280 } as const;

export type Picked = { blob: Blob; url: string };

/** Opens the phone camera, or picks a picture already on the phone. */
export function PhotoPicker({
  photo,
  onChange,
  disabled,
}: {
  photo: Picked | null;
  onChange: (photo: Picked | null) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);

  // Let go of the old picture when it is replaced or the box closes.
  useEffect(() => {
    if (!photo) return;
    return () => URL.revokeObjectURL(photo.url);
  }, [photo]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const blob = await prepareImage(file, SHAPE);
      onChange({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      toast.error(e instanceof ImagePrepError ? e.message : "We couldn't use that picture. Try another one.");
    } finally {
      setBusy(false);
    }
  }

  const input = (suffix: string, camera: boolean) => (
    <input
      id={`${id}-${suffix}`}
      type="file"
      accept="image/*"
      {...(camera ? { capture: "environment" as const } : {})}
      className="peer sr-only"
      disabled={disabled || busy}
      onChange={(e) => {
        void pick(e.target.files?.[0]);
        // The same picture can be picked again.
        e.target.value = "";
      }}
    />
  );

  if (photo) {
    return (
      <div className="relative overflow-hidden rounded-card bg-primary/[0.06]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.url} alt={t("Your photo")} className="max-h-72 w-full object-contain" />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="absolute top-3 right-3"
          disabled={disabled}
          onClick={() => onChange(null)}>
          <XIcon /> Remove photo
        </Button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[2fr_1fr] gap-3">
      <div>
        {input("camera", true)}
        <label
          htmlFor={`${id}-camera`}
          className="flex h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-card bg-primary px-3 text-center text-sm font-semibold text-primary-foreground transition-colors peer-focus-visible:ring-4 peer-focus-visible:ring-ring hover:bg-primary-hover">
          {busy ? <Loader2 className="size-8 animate-spin" /> : <CameraIcon className="size-8" />}
          Take a photo
        </label>
      </div>
      <div>
        {input("file", false)}
        <label
          htmlFor={`${id}-file`}
          className="flex h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-card bg-primary/[0.06] px-2 text-center text-sm font-semibold text-foreground transition-colors peer-focus-visible:ring-4 peer-focus-visible:ring-ring hover:bg-primary/10">
          <ImageUpIcon className="size-7 text-primary" />
          From the phone
        </label>
      </div>
    </div>
  );
}

// Pictures already loaded, so the list doesn't load them again each time.
const loaded = new Map<string, Promise<string>>();
function pictureUrl(id: string): Promise<string> {
  let url = loaded.get(id);
  if (!url) {
    url = Housekeeping.photo(id).then((b) => URL.createObjectURL(b));
    url.catch(() => loaded.delete(id));
    loaded.set(id, url);
  }
  return url;
}

/** A saved photo; a tap shows it big. */
export function ProblemPhoto({ id, label, className }: { id: string; label: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [big, setBig] = useState(false);

  useEffect(() => {
    let live = true;
    pictureUrl(id).then(
      (u) => live && setUrl(u),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [id]);

  function retry() {
    setFailed(false);
    pictureUrl(id).then(setUrl, () => setFailed(true));
  }

  if (failed) {
    return (
      <button
        type="button"
        onClick={retry}
        className={cn("grid place-items-center rounded-2xl bg-muted px-2 text-center text-xs text-muted-foreground", className)}>
        Photo didn&apos;t load. Tap to try again.
      </button>
    );
  }
  if (!url) return <Skeleton className={cn("rounded-2xl", className)} />;
  return (
    <>
      <button
        type="button"
        onClick={() => setBig(true)}
        aria-label={t("Show the photo big: {label}", { label: t(label) })}
        className={cn(
          "relative block overflow-hidden rounded-2xl bg-primary/[0.06] outline-none focus-visible:ring-4 focus-visible:ring-ring",
          className,
        )}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="" className="size-full object-cover" />
        <span className="absolute bottom-2 left-2 rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-foreground">
          {label}
        </span>
      </button>
      <Dialog open={big} onOpenChange={setBig}>
        <DialogContent className="max-w-3xl p-3 pt-14">
          <DialogTitle className="sr-only">{label}</DialogTitle>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="" className="max-h-[75vh] w-full rounded-2xl object-contain" />
        </DialogContent>
      </Dialog>
    </>
  );
}
