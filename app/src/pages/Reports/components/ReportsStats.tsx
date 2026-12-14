import { t } from "@/i18n";
import React from 'react';
import { BarChart2, DollarSign, TrendingUp, Calendar } from "@/components/icons";
import StatsCard from '@/components/common/StatsCard';
import { ReportData } from '../types';
import { formatETB } from '@/lib/format';

interface ReportsStatsProps {
  reportData: ReportData;
}

export const ReportsStats: React.FC<ReportsStatsProps> = ({ reportData }) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <StatsCard
        title="Today's orders"
        value={reportData.dailyStats.totalOrders}
        subtitle={t("Cafe: {cafeOrders} | Restaurant: {restaurantOrders} | Barista: {baristaOrders}", { cafeOrders: reportData.dailyStats.cafeOrders, restaurantOrders: reportData.dailyStats.restaurantOrders, baristaOrders: reportData.dailyStats.baristaOrders })}
        icon={<BarChart2 className="w-5 h-5" />}
        variant="info"
      />
      <StatsCard
        title="Money in today"
        value={`${formatETB((reportData.dailyStats.paidRevenue || 0))}`}
        subtitle="Paid orders only"
        icon={<DollarSign className="w-5 h-5" />}
        variant="success"
      />
      <StatsCard
        title="Orders this week"
        value={reportData.weeklyStats.totalOrders}
        subtitle={t("Average order: {amount}", { amount: formatETB((reportData.weeklyStats.avgPaidOrderValue || 0)) })}
        icon={<TrendingUp className="w-5 h-5" />}
        variant="default"
      />
      <StatsCard
        title="Growth this month"
        value={`${(reportData.monthlyStats.growth || 0) >= 0 ? '+' : ''}${(reportData.monthlyStats.growth || 0).toFixed(1)}%`}
        subtitle={t("{amount} this month", { amount: formatETB((reportData.monthlyStats.paidRevenue || 0)) })}
        icon={<Calendar className="w-5 h-5" />}
        variant="warning"
      />
    </div>
  );
};

export default ReportsStats;
