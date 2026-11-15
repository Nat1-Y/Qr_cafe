"use client";

import { useRef, useState } from "react";
import { ImageUpIcon, Loader2Icon, Trash2Icon } from "@/components/icons";

import { Button } from "@/components/ui/button";
import { BrandPreview } from "@/components/brand/brand-preview";
import { cn } from "@/lib/utils";

/**
 * Pick a business's logo and see it straight away on a staff screen and on
 * the guest menu. The logo is the only thing that changes per business; the
 * colours are always NYT Software Solutions' own.
 */
export function LogoPicker({
  name,
  logoSrc,
  onLogoFile,
  onLogoRemove,
  logoBusy = false,
}: {
  /** The business name shown in the preview. */
  name: string;
  logoSrc: string | null;
  onLogoFile: (file: File) => void;
  onLogoRemove: () => void;
  logoBusy?: boolean;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const pickFile = (f: File | undefined) => f && onLogoFile(f);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-12">
      <section className="space-y-4" aria-label="Logo">
        <div>
          <h3 className="font-medium text-foreground">Logo</h3>
          <p className="text-meta text-muted-foreground">Shown in the sidebar, on sign-in pages, on the guest menu and on table cards.</p>
        </div>
        <div className="flex items-center gap-5">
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
              pickFile(e.dataTransfer.files?.[0]);
            }}
            disabled={logoBusy}
            aria-label={logoSrc ? "Change logo" : "Upload a logo"}
            className={cn(
              "group relative grid size-28 shrink-0 place-items-center overflow-hidden rounded-3xl transition-all outline-none focus-visible:ring-4 focus-visible:ring-ring",
              logoSrc ? "bg-white shadow-soft" : "border-2 border-dashed border-input bg-muted/50 text-muted-foreground hover:border-primary/40 hover:bg-muted",
              dragging && "border-primary bg-highlight",
            )}>
            {logoSrc ? (
              // eslint-disable-next-line @next/next/no-img-element -- local preview / same-origin logo
              <img src={logoSrc} alt="" className="size-full object-contain p-3" />
            ) : (
              <span className="flex flex-col items-center gap-1.5 text-xs">
                <ImageUpIcon className="size-6" />
                Drop or tap
              </span>
            )}
            {logoBusy ? (
              <span className="absolute inset-0 grid place-items-center bg-white/70">
                <Loader2Icon className="size-6 animate-spin text-primary" />
              </span>
            ) : null}
          </button>
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={logoBusy}>
                <ImageUpIcon /> {logoSrc ? "Change" : "Upload logo"}
              </Button>
              {logoSrc ? (
                <Button type="button" variant="ghost" size="sm" onClick={onLogoRemove} disabled={logoBusy} className="text-muted-foreground hover:text-destructive">
                  <Trash2Icon /> Remove
                </Button>
              ) : null}
            </div>
            <p className="max-w-56 text-xs text-muted-foreground">PNG with a clear background looks best. Any size; we shrink it for you.</p>
          </div>
        </div>
        <p className="max-w-sm text-xs text-muted-foreground">
          With no logo, the business&apos;s initials are shown. Colours and the rest of the look stay the same for every business.
        </p>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            pickFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </section>

      <div className="lg:sticky lg:top-20 lg:self-start">
        <BrandPreview name={name} logoSrc={logoSrc} />
      </div>
    </div>
  );
}
