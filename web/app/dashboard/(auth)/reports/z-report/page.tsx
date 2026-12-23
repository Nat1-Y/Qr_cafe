"use client";

import { useState } from "react";

import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { DateFilterBar, type DateRange } from "@/components/date-filter-bar";
import { ZReport } from "@/components/reports/z-report";

// The food & drinks manager's Z report: only the end of day report, nothing
// else from Sales & reports. Pick a day (Today by default), then Print.
export default function ZReportPage() {
  const [range, setRange] = useState<DateRange | null>(null);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Z report" description="Each day's sales, ready to print." />
      <DateFilterBar inline onChange={setRange} />
      {range ? (
        <ZReport dateFrom={range.from ?? ""} dateTo={range.to ?? ""} />
      ) : (
        <Skeleton className="h-40 rounded-card" />
      )}
    </div>
  );
}
