import * as React from 'react';
import { cn } from '@/lib/utils';

interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
}

/** A simple on/off pill switch. */
export const Switch: React.FC<SwitchProps> = ({ checked, onCheckedChange, disabled, className, ...rest }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onCheckedChange(!checked)}
    className={cn(
      'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200',
      'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50',
      checked ? 'bg-primary' : 'bg-muted-foreground/25',
      className,
    )}
    {...rest}
  >
    <span
      className={cn(
        'inline-block h-5 w-5 rounded-full bg-white shadow-soft transition-transform duration-200 motion-reduce:transition-none',
        checked ? 'translate-x-6' : 'translate-x-1',
      )}
    />
  </button>
);

export default Switch;
