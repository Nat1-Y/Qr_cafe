"use client";

import { createContext, useContext } from "react";

/**
 * True when a page is drawn inside another page (the Daily work cards open
 * Orders, Money in… right under the cards). Its card already shows the name,
 * and the opened part has its own heading, so the title is left out.
 */
export const EmbeddedPage = createContext(false);

export function PageHeader({
  title,
  description,
  eyebrow,
  action,
}: {
  title: string;
  /** Muted line of context under the title, e.g. "Friday, 9 October · 24 open orders". */
  description?: React.ReactNode;
  /** Small green label above the title. */
  eyebrow?: React.ReactNode;
  /** Right side: a pill search and one primary pill action. */
  action?: React.ReactNode;
}) {
  const embedded = useContext(EmbeddedPage);
  if (embedded && !description && !action) return null;
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-1">{eyebrow}</p>}
        {!embedded && (
          <h1 className="text-[26px] leading-tight font-medium tracking-[-0.025em] text-foreground sm:text-title">
            {title}
          </h1>
        )}
        {description && <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action && (
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">{action}</div>
      )}
    </div>
  );
}
