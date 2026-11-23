"use client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UnitSelect } from "./UnitSelect";

export type UnitFields = { unit: string; base_unit: string; pieces_per_unit: string };

/** Small unit, buying unit and how many small in one buying unit. */
export function ItemUnitFields({
  value,
  onUnitsChange,
  onPiecesChange,
}: {
  value: UnitFields;
  /** Unit change; the caller fills in the size when it is known. */
  onUnitsChange: (patch: { unit?: string; base_unit?: string }) => void;
  onPiecesChange: (pieces: string) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Small unit (for example gram)</Label>
          <UnitSelect value={value.base_unit} onChange={(v) => onUnitsChange({ base_unit: v })} />
          <p className="text-xs text-muted-foreground">The smallest amount you count and use.</p>
        </div>
        <div className="space-y-2">
          <Label>Buying unit (for example kg bag)</Label>
          <UnitSelect value={value.unit} onChange={(v) => onUnitsChange({ unit: v })} />
          <p className="text-xs text-muted-foreground">How you buy it.</p>
        </div>
      </div>

      <div className="space-y-2">
        <Label>
          {value.base_unit && value.unit
            ? `How many ${value.base_unit} in 1 ${value.unit}?`
            : "How many small units in one buying unit"}
        </Label>
        <Input
          type="number"
          min={1}
          step="any"
          value={value.pieces_per_unit}
          onChange={(e) => onPiecesChange(e.target.value)}
        />
        {Number(value.pieces_per_unit) > 0 && value.unit !== value.base_unit && (
          <div className="rounded bg-muted/50 p-2 text-xs text-muted-foreground">
            1 {value.unit} ={" "}
            <strong>
              {Number(value.pieces_per_unit)} {value.base_unit}
            </strong>
          </div>
        )}
      </div>
    </>
  );
}
