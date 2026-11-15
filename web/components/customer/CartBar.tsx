"use client";

import { ArrowRightIcon } from "@/components/icons";
import { formatETB } from "@/lib/format";
import { useI18n } from "@/lib/customer/i18n";

/**
 * "See my order · 3 items · 340 ETB →" button pinned to the bottom of the
 * menu. Re-keyed on every count change so it gives a small, motion-safe bump
 * when something is added.
 */
export function CartBar({
  count,
  total,
  showPrice,
  onOpen,
}: {
  count: number;
  total: number;
  showPrice: boolean;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  if (count <= 0) return null;
  const items = count === 1 ? t("itemCountOne") : t("itemCount", { n: count });
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 bg-gradient-to-t from-white via-white/85 to-transparent pt-8">
      <div className="mx-auto max-w-lg px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
        <button
          key={count}
          type="button"
          onClick={onOpen}
          className="pointer-events-auto flex min-h-14 w-full items-center gap-3 rounded-full bg-primary py-2.5 pr-5 pl-2.5 text-left text-primary-foreground shadow-glow transition-colors outline-none hover:bg-primary-hover focus-visible:ring-4 focus-visible:ring-ring motion-safe:animate-in motion-safe:zoom-in-[0.98] motion-safe:duration-200">
          <span
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-foreground/20 text-sm font-semibold tabular-nums">
            {count}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[0.9375rem] leading-tight font-semibold">{t("seeOrder")}</span>
            <span className="block text-[0.8125rem] opacity-80">
              {items}
              {showPrice ? ` · ${formatETB(total)}` : ""}
            </span>
          </span>
          <ArrowRightIcon className="size-5 shrink-0" aria-hidden />
        </button>
      </div>
    </div>
  );
}
