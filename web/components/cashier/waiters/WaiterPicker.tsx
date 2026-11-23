"use client";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { roleLabel } from "@/lib/auth";
import { initials } from "@/lib/cashier/queue";

export type Employee = {
  id: string;
  username?: string;
  full_name: string;
  role: string;
  is_active: boolean;
};

/** Grid of waiters to pick from. */
export function WaiterPicker({
  employees,
  loading,
  onPick,
}: {
  employees: Employee[];
  loading: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <Card>
      <CardContent className="space-y-4">
        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-16 w-full rounded-lg" />
            ))}
          </div>
        ) : employees.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">No waiter by that name.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {employees.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => onPick(e.id)}
                className="group flex min-h-14 items-center gap-3 rounded-card bg-card shadow-soft p-3 text-left transition-colors outline-none hover:bg-row-hover focus-visible:ring-4 focus-visible:ring-ring">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-highlight text-sm font-semibold text-highlight-foreground">
                  {initials(e.full_name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-foreground">{e.full_name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5">
                    <span className={`h-1.5 w-1.5 rounded-full ${e.is_active ? "bg-success" : "bg-muted-foreground"}`} />
                    <span className="truncate text-xs text-muted-foreground">{roleLabel(e.role)}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
