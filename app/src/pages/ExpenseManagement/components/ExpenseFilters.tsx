import React from 'react';
import { Filter } from "@/components/icons";
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ExpenseFilters as ExpenseFiltersType } from '../types';

interface ExpenseFiltersProps {
  filters: ExpenseFiltersType;
  categories: string[];
  paymentMethods: string[];
  onFilterChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onCategoryChange: (value: string) => void;
  onPaymentMethodChange: (value: string) => void;
  onApplyFilters: (event: React.FormEvent) => void;
  onResetFilters: () => void;
}

export const ExpenseFilters: React.FC<ExpenseFiltersProps> = ({
  filters,
  categories,
  paymentMethods,
  onFilterChange,
  onCategoryChange,
  onPaymentMethodChange,
  onApplyFilters,
  onResetFilters,
}) => {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-4">
        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-primary" />
          <CardTitle>Filters</CardTitle>
        </div>
        <Button variant="ghost" size="sm" onClick={onResetFilters}>
          Clear filters
        </Button>
      </CardHeader>
      <CardContent>
        <form onSubmit={onApplyFilters} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <div className="space-y-1.5 md:col-span-2">
            <Label>Search</Label>
            <Input
              name="search"
              value={filters.search}
              onChange={onFilterChange}
              placeholder="Search name, who was paid, or notes"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Category</Label>
            <Select value={filters.category} onValueChange={onCategoryChange}>
              <SelectTrigger><SelectValue placeholder="All categories" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all_cats">All categories</SelectItem>
                {categories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Paid with</Label>
            <Select value={filters.payment_method} onValueChange={onPaymentMethodChange}>
              <SelectTrigger><SelectValue placeholder="All payment types" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all_methods">All payment types</SelectItem>
                {paymentMethods.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>From date</Label>
            <Input name="dateFrom" type="date" value={filters.dateFrom} onChange={onFilterChange} />
          </div>
          <div className="space-y-1.5">
            <Label>To date</Label>
            <Input name="dateTo" type="date" value={filters.dateTo} onChange={onFilterChange} />
          </div>
          <div className="space-y-1.5">
            <Label>Lowest amount</Label>
            <Input
              name="minAmount"
              type="number"
              min="0"
              step="0.01"
              value={filters.minAmount}
              onChange={onFilterChange}
              placeholder="Lowest ETB"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Highest amount</Label>
            <Input
              name="maxAmount"
              type="number"
              min="0"
              step="0.01"
              value={filters.maxAmount}
              onChange={onFilterChange}
              placeholder="Highest ETB"
            />
          </div>
          <Button type="submit" className="sm:col-span-2 md:col-span-4 mt-2">
            <Filter />
            Show results
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};
export default ExpenseFilters;
