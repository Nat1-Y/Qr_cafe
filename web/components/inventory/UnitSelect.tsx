"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { UNIT_DEFS, UNIT_GROUPS } from "@/lib/inventory/stock";

/**
 * Dropdown of common units, with "Other…" for anything not in the list.
 * A unit typed earlier stays editable when the form opens again.
 */
export function UnitSelect({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Extra classes for the field itself, e.g. a bigger size. */
  className?: string;
}) {
  const [customMode, setCustomMode] = useState(value !== "" && !(value in UNIT_DEFS));

  if (customMode) {
    return (
      <div className="flex gap-2">
        <Input className={className} value={value} placeholder="Other unit" onChange={(e) => onChange(e.target.value)} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={className}
          onClick={() => {
            setCustomMode(false);
            onChange("piece");
          }}>
          List
        </Button>
      </div>
    );
  }

  return (
    <select
      value={value}
      onChange={(e) => {
        if (e.target.value === "__custom__") {
          setCustomMode(true);
          onChange("");
        } else {
          onChange(e.target.value);
        }
      }}
      className={cn(
        "h-10 rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50 w-full",
        className,
      )}>
      {UNIT_GROUPS.map((g) => (
        <optgroup key={g.group} label={g.group}>
          {g.units.map((u) => (
            <option key={u.value} value={u.value}>
              {u.label}
            </option>
          ))}
        </optgroup>
      ))}
      <option value="__custom__">Other…</option>
    </select>
  );
}
