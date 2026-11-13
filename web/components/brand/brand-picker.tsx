"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CheckIcon, ImageUpIcon, Loader2Icon, PipetteIcon, RotateCcwIcon, Trash2Icon, WandSparklesIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BrandPreview } from "@/components/brand/brand-preview";
import { BRAND_SWATCHES, PLATFORM_COLOR, deriveTheme, logoColors, normalizeHex } from "@/lib/brand-theme";
import { cn } from "@/lib/utils";

/** Strong colours in a picture (same-origin or a blob: URL), for "From your logo". */
async function colorsFromImage(src: string): Promise<string[]> {
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  await img.decode();
  const size = 72;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  return logoColors(ctx.getImageData(0, 0, size, size).data, 4);
}

function Swatch({ color, picked, onPick, label }: { color: string; picked: boolean; onPick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-label={label ?? color}
      aria-pressed={picked}
      title={label ?? color.toUpperCase()}
      className={cn(
        "relative grid size-9 place-items-center rounded-full transition-transform duration-150 outline-none hover:scale-110 focus-visible:ring-4 focus-visible:ring-ring",
        picked && "scale-110 ring-2 ring-offset-2 ring-offset-card",
      )}
      style={{ background: color, ...(picked ? ({ "--tw-ring-color": color } as React.CSSProperties) : {}) }}>
      {picked ? <CheckIcon className="size-4 text-white drop-shadow-[0_1px_1px_rgb(0_0_0/0.35)]" strokeWidth={3} /> : null}
    </button>
  );
}

/**
 * Pick a business's logo and colour, and see the result straight away: the
 * staff screens and the guest menu, in the colours the system will really use.
 */
export function BrandPicker({
  name,
  color,
  onColorChange,
  logoSrc,
  onLogoFile,
  onLogoRemove,
  logoBusy = false,
}: {
  /** The business name shown in the preview. */
  name: string;
  /** "#rrggbb", or null for the platform colour. */
  color: string | null;
  onColorChange: (color: string | null) => void;
  logoSrc: string | null;
  onLogoFile: (file: File) => void;
  onLogoRemove: () => void;
  logoBusy?: boolean;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const hexId = useId();
  const [draft, setDraft] = useState(color ? color.toUpperCase() : "");
  const [draftFor, setDraftFor] = useState(color);
  const [logoPicks, setLogoPicks] = useState<{ src: string; colors: string[] } | null>(null);
  const [dragging, setDragging] = useState(false);

  // A colour picked elsewhere (swatch, colour wheel) replaces what's typed.
  if (draftFor !== color) {
    setDraftFor(color);
    setDraft(color ? color.toUpperCase() : "");
  }

  // Offer the logo's own colours as one-tap picks.
  useEffect(() => {
    if (!logoSrc) return;
    let live = true;
    colorsFromImage(logoSrc)
      .then((colors) => live && setLogoPicks({ src: logoSrc, colors }))
      .catch(() => live && setLogoPicks({ src: logoSrc, colors: [] }));
    return () => {
      live = false;
    };
  }, [logoSrc]);
  const fromLogo = logoPicks && logoPicks.src === logoSrc ? logoPicks.colors : [];

  const effective = color ?? PLATFORM_COLOR;
  const adjusted = color ? deriveTheme(color).adjusted : false;
  const pickFile = (f: File | undefined) => f && onLogoFile(f);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-12">
      <div className="space-y-9">
        {/* ---------- Logo ---------- */}
        <section className="space-y-3" aria-labelledby={`${hexId}-logo`}>
          <div>
            <h3 id={`${hexId}-logo`} className="font-medium text-foreground">
              Logo
            </h3>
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

        {/* ---------- Colour ---------- */}
        <section className="space-y-4" aria-labelledby={`${hexId}-color`}>
          <div>
            <h3 id={`${hexId}-color`} className="font-medium text-foreground">
              Brand colour
            </h3>
            <p className="text-meta text-muted-foreground">Buttons, the current page in the menu, highlights. Everything else stays calm and light.</p>
          </div>

          {fromLogo.length ? (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <WandSparklesIcon className="size-3.5" /> From your logo
              </p>
              <div className="flex flex-wrap gap-2.5">
                {fromLogo.map((c) => (
                  <Swatch key={c} color={c} picked={color === c} onPick={() => onColorChange(c)} />
                ))}
              </div>
            </div>
          ) : null}

          <div className="space-y-2">
            {fromLogo.length ? <p className="text-xs font-medium text-muted-foreground">Or pick one</p> : null}
            <div className="flex flex-wrap gap-2.5">
              {BRAND_SWATCHES.map((c) => (
                <Swatch key={c} color={c} picked={color === c} onPick={() => onColorChange(c)} />
              ))}
              {/* Any colour at all. */}
              <label
                title="Any colour"
                className="relative grid size-9 cursor-pointer place-items-center rounded-full bg-[conic-gradient(from_180deg,#ef4444,#f59e0b,#22c55e,#06b6d4,#6366f1,#d946ef,#ef4444)] transition-transform hover:scale-110 focus-within:ring-4 focus-within:ring-ring">
                <span className="grid size-6 place-items-center rounded-full bg-card">
                  <PipetteIcon className="size-3.5 text-foreground" />
                </span>
                <input
                  type="color"
                  value={effective}
                  onChange={(e) => onColorChange(normalizeHex(e.target.value))}
                  className="absolute inset-0 cursor-pointer opacity-0"
                  aria-label="Any colour"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-36">
              <span aria-hidden className="absolute top-1/2 left-3 size-4 -translate-y-1/2 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]" style={{ background: effective }} />
              <Input
                id={`${hexId}-hex`}
                aria-label="Colour code"
                value={draft}
                placeholder={PLATFORM_COLOR.toUpperCase()}
                onChange={(e) => {
                  setDraft(e.target.value);
                  // Apply as soon as a full six-digit code is typed.
                  if (/^#?[0-9a-f]{6}$/i.test(e.target.value.trim())) onColorChange(normalizeHex(e.target.value));
                }}
                onBlur={() => {
                  const hex = normalizeHex(draft);
                  if (hex) onColorChange(hex);
                  else setDraft(color ? color.toUpperCase() : "");
                }}
                className="pl-9 font-mono uppercase tabular-nums"
              />
            </div>
            {color ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => onColorChange(null)} className="text-muted-foreground">
                <RotateCcwIcon /> Use the platform colour
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">Using the platform colour (NYT navy).</span>
            )}
          </div>
          {adjusted ? (
            <p className="rounded-xl bg-highlight/60 px-3.5 py-2.5 text-xs text-highlight-foreground">
              This colour is light, so buttons use a slightly deeper shade of it. That keeps their text easy to read.
            </p>
          ) : null}
        </section>
      </div>

      {/* ---------- Live preview ---------- */}
      <div className="lg:sticky lg:top-20 lg:self-start">
        <BrandPreview name={name} color={color} logoSrc={logoSrc} />
      </div>
    </div>
  );
}
