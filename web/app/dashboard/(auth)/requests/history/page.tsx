import { PageHeader } from "@/components/page-header";
import { RequestsHistory } from "@/components/requests/requests-history";

export default function RequestsHistoryPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="History & report" description="Every request, and how many in this time." />
      <RequestsHistory />
    </div>
  );
}
