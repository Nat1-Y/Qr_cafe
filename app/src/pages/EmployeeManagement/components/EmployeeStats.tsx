import { t } from "@/i18n";
import React from 'react';
import { Users, DollarSign, TrendingDown } from "@/components/icons";
import StatsCard from '@/components/common/StatsCard';
import { formatETB } from '@/lib/format';


interface EmployeeStatsProps {
  activeSummary: any;
}

export const EmployeeStats: React.FC<EmployeeStatsProps> = ({ activeSummary }) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <StatsCard
        title="Orders total"
        value={`${formatETB(activeSummary?.orders_total)}`}
        subtitle={t("{value} orders", { value: activeSummary?.orders_count ?? 0 })}
        icon={<Users className="h-5 w-5" />}
        variant="default"
      />
      <StatsCard
        title="Paid total"
        value={`${formatETB(activeSummary?.paid_total)}`}
        subtitle={t("{value} payments", { value: activeSummary?.payments_count ?? 0 })}
        icon={<DollarSign className="h-5 w-5" />}
        variant="success"
      />
      <StatsCard
        title="Not paid yet"
        value={`${formatETB(activeSummary?.unpaid_total)}`}
        subtitle="Still owed"
        icon={<TrendingDown className="h-5 w-5" />}
        variant="destructive"
      />
    </div>
  );
};

export default EmployeeStats;
