"use client";

import { useState } from "react";
import { CheckIcon, FlameIcon, StarIcon, TimerIcon } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { formatETB } from "@/lib/format";
import { DEFAULT_NOTE_CHIPS, useI18n } from "@/lib/customer/i18n";
import { dishIcon, dishTint } from "@/lib/customer/menu-look";
import type { MenuItem } from "@/lib/customer/types";
import { BottomSheet } from "./BottomSheet";
import { BigButton, ItemImage, QuantityControl } from "./bits";

const NOTE_MAX = 200;

/**
 * Item details: a big photo, the description, how many, and "Anything
 * special?" as one-tap chips (typing is optional). Mounted with key={item.id}
 * by the parent, so quantity and note start fresh for every item.
 */
export default function ItemSheet({
  item,
  drink,
  groupName,
  open,
  onOpenChange,
  allowNotes,
  showPrice,
  canOrder,
  onAdd,
}: {
  item: MenuItem;
  drink: boolean;
  groupName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  allowNotes: boolean;
  showPrice: boolean;
  canOrder: boolean;
  onAdd: (quantity: number, note: string) => void;
}) {
  const { t, lang } = useI18n();
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const out = item.availability === "out";
  const chips = item.note_presets.length > 0 ? item.note_presets : DEFAULT_NOTE_CHIPS[lang][drink ? "drink" : "food"];

  const parts = (text: string) =>
    text
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
  const chipOn = (chip: string) => parts(note).some((p) => p.toLowerCase() === chip.toLowerCase());
  const toggleChip = (chip: string) => {
    const list = parts(note);
    const next = chipOn(chip) ? list.filter((p) => p.toLowerCase() !== chip.toLowerCase()) : [...list, chip];
    setNote(next.join(", ").slice(0, NOTE_MAX));
  };

  const total = showPrice && item.price != null ? item.price * qty : null;

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={item.name}
      hideTitle
      footer={
        canOrder && !out ? (
          <BigButton onClick={() => onAdd(qty, note.trim())}>
            {total != null ? t("addPrice", { price: formatETB(total) }) : t("addToOrder")}
          </BigButton>
        ) : undefined
      }>
      <div className="space-y-5">
        <ItemImage
          src={item.image_url}
          name={item.name}
          drink={drink}
          icon={dishIcon(item, groupName, drink)}
          tint={dishTint(item.id)}
          sizes="(max-width: 512px) 100vw, 512px"
          priority
          className={cn("-mx-5 aspect-[16/10] w-[calc(100%+2.5rem)]", !item.image_url && "aspect-[16/7]")}
        />
        <div className="space-y-3">
          <h2 className="text-xl leading-tight font-semibold tracking-tight text-foreground [overflow-wrap:anywhere]">{item.name}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {showPrice && item.price != null ? <span className="mr-1 text-lg font-semibold text-foreground tabular-nums">{formatETB(item.price)}</span> : null}
            {out ? <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-muted-foreground">{t("soldOut")}</span> : null}
            {!out && item.availability === "low" ? (
              <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-medium text-warning">{t("fewLeft")}</span>
            ) : null}
            {item.recommended ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-highlight/70 px-2.5 py-0.5 text-xs font-medium text-highlight-foreground">
                <StarIcon className="size-3.5 fill-current" aria-hidden />
                {t("recommended")}
              </span>
            ) : null}
            {item.popular ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-highlight/70 px-2.5 py-0.5 text-xs font-medium text-highlight-foreground">
                <FlameIcon className="size-3.5" aria-hidden />
                {t("popular")}
              </span>
            ) : null}
            {item.prep_minutes ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                <TimerIcon className="size-3.5" aria-hidden />
                {t("minutes", { n: item.prep_minutes })}
              </span>
            ) : null}
          </div>
          {item.description ? <p className="text-[0.9375rem] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{item.description}</p> : null}
        </div>

        {canOrder && !out ? (
          <>
            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">{t("quantity")}</p>
              <QuantityControl value={qty} onChange={(n) => setQty(Math.max(1, Math.min(50, n)))} name={item.name} />
            </div>

            {allowNotes ? (
              <div className="space-y-2">
                <label htmlFor="item-note" className="flex items-baseline justify-between gap-2 text-sm font-medium text-foreground">
                  {t("noteLabel")}
                  <span className="text-xs font-normal text-muted-foreground">{t("noteHint")}</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  {chips.map((chip) => {
                    const on = chipOn(chip);
                    return (
                      <button
                        key={chip}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleChip(chip)}
                        className={cn(
                          "inline-flex h-10 items-center gap-1 rounded-full border px-3.5 text-sm transition-colors focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none",
                          on ? "border-primary bg-highlight/60 font-medium text-highlight-foreground" : "border-border bg-card text-foreground hover:bg-row-hover",
                        )}>
                        {on ? <CheckIcon className="size-3.5" strokeWidth={3} aria-hidden /> : null}
                        {chip}
                      </button>
                    );
                  })}
                </div>
                <Textarea
                  id="item-note"
                  value={note}
                  maxLength={NOTE_MAX}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("notePlaceholder")}
                  rows={2}
                  className="min-h-14 resize-none rounded-xl text-[0.9375rem] md:text-[0.9375rem]"
                />
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </BottomSheet>
  );
}
