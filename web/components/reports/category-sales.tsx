"use client";

import { t } from "@/lib/i18n";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { formatETB } from "@/lib/format";
import type { CategorySalesItem } from "@/lib/reports";

const chartConfig = {
  revenue: { label: "Money in", color: "var(--chart-1)" },
} satisfies ChartConfig;

const compact = (value: number) =>
  new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);

export function CategorySales({ items }: { items: CategorySalesItem[] }) {
  const data = items.map((item) => ({
    ...item,
    name: item.name.charAt(0).toUpperCase() + item.name.slice(1),
  }));

  return (
    <Card>
      <CardHeader className="border-b pb-3">
        <CardTitle>Category sales</CardTitle>
        <CardDescription>Money in and amount sold for each menu category</CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        {data.length > 0 ? (
          <ChartContainer
            config={chartConfig}
            className="aspect-auto w-full"
            style={{ height: Math.max(180, data.length * 38) }}>
            <BarChart data={data} layout="vertical" margin={{ left: 4, right: 16 }}>
              <CartesianGrid horizontal={false} strokeDasharray="3 3" />
              <XAxis
                type="number"
                dataKey="revenue"
                tickLine={false}
                axisLine={{ stroke: "var(--border)" }}
                tickFormatter={(v) => compact(Number(v))}
              />
              <YAxis
                type="category"
                dataKey="name"
                tickLine={false}
                axisLine={{ stroke: "var(--border)" }}
                width={96}
                tickMargin={4}
              />
              <ChartTooltip
                cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                content={
                  <ChartTooltipContent
                    formatter={(value, name, item) => (
                      <div className="flex w-full flex-col gap-0.5">
                        <span className="text-foreground font-mono font-medium tabular-nums">
                          {formatETB(Number(value))}
                        </span>
                        <span className="text-muted-foreground">{t("{quantity} sold", { quantity: (item?.payload as any)?.quantity })}</span>
                      </div>
                    )}
                  />
                }
              />
              <Bar dataKey="revenue" fill="var(--color-revenue)" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ChartContainer>
        ) : (
          <p className="text-muted-foreground py-16 text-center text-xs font-medium">
            No sales in these dates.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
