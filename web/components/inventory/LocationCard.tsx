"use client";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  ChefHatIcon,
  ChevronRightIcon,
  CoffeeIcon,
  MapPinIcon,
  WarehouseIcon,
} from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { humanize } from "@/lib/format";
import type { PlaceStats, StockPlace } from "@/lib/inventory/stock";

/** An icon that fits the place's name: store, bar, kitchen, or a pin. */
export function LocationIcon({ place }: { place: Pick<StockPlace, "name" | "slug"> }) {
  const term = `${place.name} ${place.slug}`.toLowerCase();
  if (/store|warehouse|storage|main/.test(term)) return <WarehouseIcon className="size-5 text-primary" />;
  if (/barista|bar|coffee|cafe/.test(term)) return <CoffeeIcon className="size-5 text-warning" />;
  if (/kitchen|chef|food/.test(term)) return <ChefHatIcon className="size-5 text-success" />;
  return <MapPinIcon className="size-5 text-info" />;
}

/** One stock place: what is in stock there and what is running low. */
export function LocationCard({
  place,
  stats,
  onClick,
}: {
  place: StockPlace;
  stats: PlaceStats;
  onClick: () => void;
}) {
  return (
    <Card
      onClick={onClick}
      className={`group cursor-pointer transition-all hover:ring-primary/40 ${place.is_default ? "ring-primary/25" : ""}`}>
      <CardHeader className="border-b [.border-b]:pb-3">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="text-muted-foreground">
              <LocationIcon place={place} />
            </div>
            <div>
              <CardTitle className="transition-colors group-hover:text-primary">{place.name}</CardTitle>
              <span className="text-xs font-semibold text-muted-foreground">{humanize(place.location_type)}</span>
            </div>
          </div>
          {place.is_default && <Badge variant="success">Main</Badge>}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-md border bg-background p-2 text-center">
            <span className="block text-xs font-medium text-muted-foreground">In stock</span>
            <span className="text-lg font-semibold">{stats.inStock}</span>
          </div>
          <div className="rounded-md border bg-background p-2 text-center">
            <span className="block text-xs font-medium text-muted-foreground">Items counted</span>
            <span className="text-lg font-semibold">{stats.totalItems}</span>
          </div>
        </div>

        {stats.lowStock > 0 ? (
          <div className="flex items-center gap-2 rounded-md bg-warning/10 p-2 text-xs font-medium text-warning">
            <AlertTriangleIcon className="size-4 shrink-0" />
            <span>{stats.lowStock} item(s) running low</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-md bg-success/10 p-2 text-xs font-medium text-success">
            <CheckCircle2Icon className="size-4 shrink-0" />
            <span>All items have enough stock</span>
          </div>
        )}

        <div className="flex items-center justify-end pt-1 text-xs font-semibold text-primary transition-transform group-hover:translate-x-1">
          <span>See stock</span>
          <ChevronRightIcon className="ml-1 size-3.5" />
        </div>
      </CardContent>
    </Card>
  );
}
