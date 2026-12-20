"use client";

import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftIcon } from "@/components/icons";
import { backFrom } from "@/lib/waiter/memory";

/** The same big "Back" on top of every waiter page except the order screen. */
export function BackButton() {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <button
      type="button"
      onClick={() => router.push(backFrom(pathname))}
      className="inline-flex h-12 items-center gap-2.5 rounded-full bg-card pr-5 pl-1.5 text-base font-semibold text-foreground shadow-soft transition-colors outline-none [touch-action:manipulation] hover:bg-row-hover focus-visible:ring-4 focus-visible:ring-ring">
      <span className="grid size-9 place-items-center rounded-full bg-highlight text-highlight-foreground">
        <ArrowLeftIcon className="size-5" />
      </span>
      Back
    </button>
  );
}
