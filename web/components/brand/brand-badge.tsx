"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

/** "Tomoca Bole" → "TB", "ፍቅሬ ኩንስፓኛ" → "ፍኩ". */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = (w: string) => Array.from(w)[0] ?? "";
  return (words.length > 1 ? first(words[0]) + first(words[1]) : Array.from(words[0] ?? "?").slice(0, 2).join("")).toUpperCase();
}

/**
 * A business's round badge: its logo on white, or (no logo yet) its
 * initials in its own colour on a soft tint of that colour.
 */
export function BrandBadge({
  src,
  name,
  className,
  style,
}: {
  src: string | null | undefined;
  name: string;
  className?: string;
  /** Lets a preview use colours other than the page's. */
  style?: React.CSSProperties;
}) {
  // Remember which address failed, so a new logo gets its own chance.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImg = src && failedSrc !== src;
  return (
    <span
      style={style}
      className={cn(
        "relative inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full shadow-soft",
        showImg ? "bg-white" : "bg-brand-soft text-primary",
        className,
      )}>
      {showImg ? (
        // eslint-disable-next-line @next/next/no-img-element -- small same-origin logo; next/image adds nothing here
        <img src={src} alt="" className="size-full object-contain p-[8%]" onError={() => setFailedSrc(src)} />
      ) : (
        <span aria-hidden className="text-[0.8em] leading-none font-semibold tracking-tight">
          {initialsOf(name)}
        </span>
      )}
    </span>
  );
}
