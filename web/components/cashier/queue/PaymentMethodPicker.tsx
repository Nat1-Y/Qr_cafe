"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import cashierApi from "@/lib/cashier/api";

type Method = { id?: string; name: string; display_name?: string; is_active?: boolean };

// Used only when the café's list cannot be loaded, so the cashier is never stuck.
const CASH_ONLY: Method[] = [{ name: "cash", display_name: "Cash" }];

// One load per page visit, shared by every picker on the page.
let cached: Promise<Method[]> | null = null;
function loadMethods(): Promise<Method[]> {
  cached ??= cashierApi
    .get("/settings/payment-methods")
    .then((r: any) => {
      const list: Method[] = r?.data?.data?.payment_methods ?? r?.data?.payment_methods ?? [];
      return list.filter((m) => m?.name && m.is_active !== false);
    })
    .catch(() => {
      cached = null; // try again next time
      return [];
    });
  return cached;
}

/** "Paid with" buttons: the café's own payment types, the same list the till shows. */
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
  const [methods, setMethods] = useState<Method[] | null>(null);

  useEffect(() => {
    let alive = true;
    void loadMethods().then((list) => {
      if (alive) setMethods(list.length ? list : CASH_ONLY);
    });
    return () => {
      alive = false;
    };
  }, []);

  // The chosen one must be on the café's list, so reports never get a stray name.
  useEffect(() => {
    if (methods && methods.length && !methods.some((m) => m.name === value)) onChange(methods[0].name);
  }, [methods, value, onChange]);

  return (
    <div>
      <p className="mb-2 text-sm font-medium text-foreground">Paid with</p>
      {methods === null ? (
        <div className="flex gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-10 w-24 animate-pulse rounded-full bg-muted" />
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Paid with">
          {methods.map((m) => (
            <Button
              key={m.id ?? m.name}
              type="button"
              role="radio"
              aria-checked={value === m.name}
              variant={value === m.name ? "selected" : "outline"}
              disabled={disabled}
              onClick={() => onChange(m.name)}>
              {m.display_name || m.name}
            </Button>
          ))}
        </div>
      )}
      {hint ? <p className="mt-2 text-meta text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
