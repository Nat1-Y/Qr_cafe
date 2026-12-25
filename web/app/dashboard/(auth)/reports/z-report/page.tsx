"use client";

import { SalesReportView } from "@/components/reports/sales-report-view";

// The food & drinks manager's Z report: the same clean sales report the owner
// sees, on its own page.
export default function ZReportPage() {
  return <SalesReportView title="Z report" description="Each day's sales, ready to print." />;
}
