"use client";

import { t } from "@/lib/i18n";
import { memo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "@/lib/i18n/toast";
import {
  EyeIcon,
  EyeOffIcon,
  FlameIcon,
  ImagePlusIcon,
  Loader2Icon,
  PencilIcon,
  RefreshCwIcon,
  ShoppingBagIcon,
  StarIcon,
  Trash2Icon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { GuestMenu } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { formatETB } from "@/lib/format";
import { ImagePrepError, PHOTO_SHAPE, prepareImage } from "@/lib/image-prep";
import { guestPhotoUrl, type GuestMenuItem, type GuestMenuPatch } from "@/lib/qr";
import { cn } from "@/lib/utils";

const DESCRIPTION_MAX = 300;

function photoSrc(item: GuestMenuItem, cafeToken: string | null): string | null {
  if (!cafeToken) return null;
  if (item.photo_version) return guestPhotoUrl(cafeToken, item.id, item.photo_version);
  if (item.legacy_image === "inline") return guestPhotoUrl(cafeToken, item.id, null);
  return item.legacy_image;
}

function Tag({ tone, icon: Icon, children }: { tone: "dark" | "muted" | "warm"; icon?: typeof EyeOffIcon; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full px-2 text-xs font-medium shadow-sm backdrop-blur",
        tone === "dark" && "bg-foreground/85 text-background",
        tone === "muted" && "bg-card/90 text-muted-foreground",
        tone === "warm" && "bg-card/90 text-primary",
      )}>
      {Icon ? <Icon className="size-3.5" /> : null}
      {children}
    </span>
  );
}

function ToggleRow({
  icon: Icon,
  label,
  hint,
  checked,
  onChange,
}: {
  icon: typeof EyeIcon;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span className="flex min-w-0 items-start gap-2.5">
        <Icon className={cn("mt-0.5 size-4 shrink-0", checked ? "text-foreground" : "text-muted-foreground")} />
        <span className="min-w-0">
          <span className={cn("block text-sm font-medium", checked ? "text-foreground" : "text-muted-foreground")}>{label}</span>
          <span className="block text-xs text-muted-foreground">{hint}</span>
        </span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

/**
 * One dish on the guest menu, as the owner manages it: its photo (tap or drop
 * a picture), description, whether guests see it, whether it's on sale today,
 * and whether the café recommends it. Every change saves straight away.
 */
export const GuestMenuItemCard = memo(function GuestMenuItemCard({
  item,
  cafeToken,
  onChange,
}: {
  item: GuestMenuItem;
  cafeToken: string | null;
  onChange: (item: GuestMenuItem) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.description ?? "");
  const [savingText, setSavingText] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const src = photoSrc(item, cafeToken);
  const offMenu = item.hidden || !item.is_available;

  /** Optimistic change: show it now, save it, undo if saving fails. */
  const change = async (patch: GuestMenuPatch, failText: string) => {
    const before = item;
    onChange({ ...item, ...patch });
    try {
      onChange(await GuestMenu.update(item.id, patch));
    } catch (e) {
      onChange(before);
      toast.error(friendlyError(e, failText));
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const image = await prepareImage(file, PHOTO_SHAPE);
      onChange(await GuestMenu.putPhoto(item.id, image));
    } catch (e) {
      toast.error(e instanceof ImagePrepError ? e.message : friendlyError(e, "Couldn't upload the photo. Please try again."));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const removePhoto = async () => {
    setUploading(true);
    try {
      onChange(await GuestMenu.deletePhoto(item.id));
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't remove the photo. Please try again."));
    } finally {
      setUploading(false);
    }
  };

  const saveDescription = async () => {
    const text = draft.trim();
    if (text === (item.description ?? "")) {
      setEditing(false);
      return;
    }
    setSavingText(true);
    try {
      onChange(await GuestMenu.update(item.id, { description: text }));
      setEditing(false);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the description. Please try again."));
    } finally {
      setSavingText(false);
    }
  };

  const dropProps = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      void upload(e.dataTransfer.files?.[0]);
    },
  };

  return (
    <article
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition-[border-color,box-shadow]",
        item.recommended ? "border-primary/40 ring-1 ring-primary/20" : "border-border",
      )}>
      {/* Photo */}
      <div className="relative aspect-[4/3] bg-secondary" {...dropProps}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- API-served photos, shown as-is
          <img
            src={src}
            alt={item.name}
            loading="lazy"
            className={cn("size-full object-cover transition-[filter]", offMenu && "grayscale")}
          />
        ) : (
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className={cn(
              "flex size-full flex-col items-center justify-center gap-1.5 border-b border-dashed border-border text-muted-foreground transition-colors hover:bg-highlight/40 hover:text-primary focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset",
            )}>
            <ImagePlusIcon className="size-7" strokeWidth={1.5} />
            <span className="text-sm font-medium">Add a photo</span>
            <span className="text-xs">or drop one here</span>
          </button>
        )}

        {dragging ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-primary/15 ring-2 ring-primary ring-inset">
            <span className="rounded-full bg-card px-3 py-1 text-sm font-medium text-primary shadow-sm">Drop to use this photo</span>
          </div>
        ) : null}
        {uploading ? (
          <div className="absolute inset-0 flex items-center justify-center bg-background/70">
            <Loader2Icon className="size-7 animate-spin text-primary" />
          </div>
        ) : null}

        <div className="pointer-events-none absolute top-2 left-2 flex flex-wrap gap-1.5">
          {item.hidden ? (
            <Tag tone="dark" icon={EyeOffIcon}>
              Hidden from guests
            </Tag>
          ) : null}
          {!item.is_available ? <Tag tone="dark">Not available</Tag> : null}
          {item.is_available && item.availability === "out" ? <Tag tone="muted">Out of stock</Tag> : null}
          {item.popular ? (
            <Tag tone="warm" icon={FlameIcon}>
              Popular
            </Tag>
          ) : null}
        </div>

        {src && !uploading ? (
          <div className="absolute right-2 bottom-2 flex gap-1.5">
            <Button size="sm" variant="secondary" className="h-8 bg-card/90 shadow-sm backdrop-blur" onClick={() => fileInput.current?.click()}>
              <RefreshCwIcon /> Change
            </Button>
            <Button
              size="icon-sm"
              variant="secondary"
              className="bg-card/90 text-destructive shadow-sm backdrop-blur hover:text-destructive"
              onClick={() => void removePhoto()}
              aria-label={t("Remove the photo of {name}", { name: item.name })}>
              <Trash2Icon />
            </Button>
          </div>
        ) : null}
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/*"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => void upload(e.target.files?.[0])}
        />
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="leading-snug font-medium text-foreground [overflow-wrap:anywhere]">{item.name}</h3>
            {item.price != null ? <p className="text-sm text-muted-foreground tabular-nums">{formatETB(item.price)}</p> : null}
          </div>
          <button
            type="button"
            onClick={() => void change({ recommended: !item.recommended }, "Couldn't change this. Please try again.")}
            aria-pressed={item.recommended}
            title={item.recommended ? "Recommended to guests" : "Recommend to guests"}
            className={cn(
              "-mt-1 -mr-1 inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none",
              item.recommended ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}>
            <StarIcon className={cn("size-3.5", item.recommended && "fill-current")} />
            {item.recommended ? "Recommended" : "Recommend"}
          </button>
        </div>

        {editing ? (
          <div className="space-y-2">
            <Textarea
              autoFocus
              value={draft}
              maxLength={DESCRIPTION_MAX}
              rows={3}
              placeholder="What's in it, how it tastes, how it's served…"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setDraft(item.description ?? "");
                  setEditing(false);
                }
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void saveDescription();
              }}
              className="resize-none text-sm"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground tabular-nums">
                {draft.length}/{DESCRIPTION_MAX}
              </span>
              <span className="flex gap-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setDraft(item.description ?? "");
                    setEditing(false);
                  }}
                  disabled={savingText}>
                  Cancel
                </Button>
                <Button size="sm" onClick={() => void saveDescription()} disabled={savingText}>
                  {savingText ? <Loader2Icon className="animate-spin" /> : null} Save
                </Button>
              </span>
            </div>
          </div>
        ) : item.description ? (
          <button
            type="button"
            onClick={() => {
              setDraft(item.description ?? "");
              setEditing(true);
            }}
            className="group -mx-1.5 rounded-lg px-1.5 py-1 text-left text-sm text-body transition-colors hover:bg-secondary/70 focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
            <span className="line-clamp-3 [overflow-wrap:anywhere]">{item.description}</span>
            <span className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              <PencilIcon className="size-3" /> Edit
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraft("");
              setEditing(true);
            }}
            className="-mx-1.5 inline-flex items-center gap-1.5 self-start rounded-lg px-1.5 py-1 text-sm font-medium text-primary hover:bg-highlight/40 focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
            <PencilIcon className="size-3.5" /> Add a description
          </button>
        )}

        <div className="mt-auto space-y-3 border-t border-border pt-3">
          <ToggleRow
            icon={item.hidden ? EyeOffIcon : EyeIcon}
            label="Show on guest menu"
            hint="Off: hidden from the QR menu. Staff can still sell it."
            checked={!item.hidden}
            onChange={(on) => void change({ hidden: !on }, "Couldn't change this. Please try again.")}
          />
          <ToggleRow
            icon={ShoppingBagIcon}
            label="Available today"
            hint="Off: not on sale anywhere, for staff too."
            checked={item.is_available}
            onChange={(on) => void change({ is_available: on }, "Couldn't change this. Please try again.")}
          />
        </div>
      </div>
    </article>
  );
});
