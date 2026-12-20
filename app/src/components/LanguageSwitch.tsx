// English ↔ አማርኛ. Each word is written in its own language so anyone can
// find their way back. The choice stays on this computer.
import { getLang, switchLang } from '@/i18n';
import { cn } from '@/lib/utils';

export const nextLangLabel = () => (getLang() === 'am' ? 'English' : 'አማርኛ');
export const switchToOtherLang = () => switchLang(getLang() === 'am' ? 'en' : 'am');

export function LanguageSwitch({ className }: { className?: string }) {
  return (
    <button
      type="button"
      data-no-translate
      onClick={switchToOtherLang}
      className={cn(
        'inline-flex h-9 items-center rounded-full bg-muted px-3.5 text-meta font-semibold text-foreground transition-colors hover:bg-muted/70',
        className,
      )}
    >
      {nextLangLabel()}
    </button>
  );
}
