"use client";

// English ↔ አማርኛ. Each word is written in its own language so anyone can
// find their way back.
import { getLang, switchLang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function LanguageSwitch({ className }: { className?: string }) {
  const next = getLang() === "am" ? "en" : "am";
  return (
    <button
      type="button"
      data-no-translate
      onClick={() => switchLang(next)}
      className={cn(
        "inline-flex h-9 items-center rounded-full bg-muted px-3.5 text-meta font-semibold text-foreground transition-colors hover:bg-muted/70",
        className,
      )}
    >
      {next === "en" ? "English" : "አማርኛ"}
    </button>
  );
}
