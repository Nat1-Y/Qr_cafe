"use client";
import { Button } from "@/components/ui/button";
import { PAYMENT_METHODS } from "@/lib/cashier/queue";

/** "Paid with" buttons: Cash, Card, Bank transfer, Mobile money. */
export function PaymentMethodPicker({
  value,
  onChange,
  disabled,
  hint,
}: {
  value: string;
  onChange: (method: string) => void;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <div>
      <p className="mb-2 text-sm font-medium text-foreground">Paid with</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Paid with">
        {PAYMENT_METHODS.map((m) => (
          <Button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={value === m.value}
            variant={value === m.value ? "selected" : "outline"}
            disabled={disabled}
            onClick={() => onChange(m.value)}>
            {m.label}
          </Button>
        ))}
      </div>
      {hint ? <p className="mt-2 text-meta text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
