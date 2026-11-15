"use client";

import { AlertCircleIcon } from "@/components/icons";
import { formatETB } from "@/lib/format";
import { useI18n } from "@/lib/customer/i18n";
import type { MenuChange } from "@/lib/customer/types";
import { BottomSheet } from "./BottomSheet";
import { BigButton } from "./bits";

/** "We updated your order": what changed on the menu while the guest chose. */
export default function ChangesDialog({
  changes,
  onDone,
}: {
  changes: MenuChange[];
  onDone: () => void;
}) {
  const { t } = useI18n();
  return (
    <BottomSheet
      open
      onOpenChange={(o) => !o && onDone()}
      title={t("changedTitle")}
      description={t("changedBody")}
      footer={<BigButton onClick={onDone}>{t("reviewOrder")}</BigButton>}>
      <ul className="space-y-2" role="list">
        {changes.map((c) => (
          <li key={`${c.menu_item_id}-${c.reason}`} className="flex gap-2.5 rounded-xl bg-warning-soft px-3.5 py-3 text-warning">
            <AlertCircleIcon className="mt-px size-4 shrink-0" aria-hidden />
            <span className="text-sm font-medium">
              {t(`changed_${c.reason}`, {
                name: c.name ?? t("someItem"),
                price: c.price != null ? formatETB(c.price) : "",
              })}
            </span>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}
