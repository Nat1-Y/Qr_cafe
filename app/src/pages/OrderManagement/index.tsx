import { t, tn } from "@/i18n";
import React, { useState, useMemo } from 'react';
import { useAuth } from '@/context/AuthContext';
import { AlertTriangle, X } from "@/components/icons";
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import PageHeader from '@/components/layout/PageHeader';
import { useOrderData } from './hooks/useOrderData';
import { useOrderFiltering } from './hooks/useOrderFiltering';
import { DateFilter } from './components/DateFilter';
import { QueryBar } from './components/QueryBar';
import { OrdersList } from './components/OrdersList';
import { OrderStats } from './components/OrderStats';
import { CreateOrderDialog } from './components/CreateOrderDialog';

interface OrderManagementProps {
  initialFilterStatus?: string;
}

const OrderManagement: React.FC<OrderManagementProps> = ({ initialFilterStatus = 'all' }) => {
  const { user } = useAuth();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [addItemsTarget, setAddItemsTarget] = useState<any>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState(() => initialFilterStatus || 'all');
  const [filterType, setFilterType] = useState('all');
  const [selectedDate, setSelectedDate] = useState('today');
  const [inventoryShortage, setInventoryShortage] = useState<any[] | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const { loading, orders, menuMainCategoryById, paidOrderIdSet, menuItems, usersMap, updateOrderStatus, lookbackDays, floorDate } =
    useOrderData(showCreateModal, user);

  const { filteredOrders } = useOrderFiltering(
    orders,
    menuMainCategoryById,
    paidOrderIdSet,
    searchTerm,
    filterStatus,
    filterType,
    selectedDate,
    user,
    floorDate
  );

  // Reset to page 1 when filters change
  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterStatus, filterType, selectedDate]);

  // Pagination logic
  const paginatedOrders = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    return filteredOrders.slice(startIndex, endIndex);
  }, [filteredOrders, currentPage]);

  const totalPages = Math.ceil(filteredOrders.length / itemsPerPage);

  const handleCreateOrder = () => {
    setInventoryShortage(null);
    setShowCreateModal(true);
  };

  if (loading) {
    return (
      <div className="p-4 md:p-8 space-y-6">
        <Skeleton className="h-20 w-full rounded-card" />
        <Skeleton className="h-14 w-full" />
        <div className="space-y-4">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 space-y-6">
      <PageHeader
        title="Orders"
        description="Every order, newest first."
      />

      <OrderStats orders={filteredOrders} paidOrderIdSet={paidOrderIdSet} />

      {inventoryShortage && inventoryShortage.length > 0 && (
        <div className="rounded-card border border-destructive/30 bg-destructive-soft p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="rounded-full bg-destructive-soft p-2 text-destructive">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div className="space-y-1">
                <p className="font-semibold text-destructive">Not enough stock for this order</p>
                <p className="text-sm text-destructive">
                  The order was not sent because some ingredients are running out.
                </p>
                <ul className="space-y-1 text-sm text-destructive">
                  {inventoryShortage.slice(0, 3).map((item, index) => (
                    <li key={`${item.inventory_item_id}-${item.location_id}-${index}`}>{t("{inventory_item_name} at {location_name}: needs {required}, has {available} {unit}", { inventory_item_name: item.inventory_item_name, location_name: item.location_name, required: item.required, available: item.available, unit: item.unit })}</li>
                  ))}
                  {inventoryShortage.length > 3 && (
                    <li>{tn(inventoryShortage.length - 3, "And {n} more item running out.", "And {n} more items running out.")}</li>
                  )}
                </ul>
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setInventoryShortage(null)} className="text-destructive hover:bg-destructive-soft hover:text-destructive">
              <X />
              Close
            </Button>
          </div>
        </div>
      )}

      <DateFilter selectedDate={selectedDate} onDateChange={setSelectedDate} lookbackDays={lookbackDays} />
      <QueryBar
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        filterStatus={filterStatus}
        onStatusChange={setFilterStatus}
        filterType={filterType}
        onTypeChange={setFilterType}
        userRole={user?.role}
        paidOrderIdSet={paidOrderIdSet}
        menuMainCategoryById={menuMainCategoryById}
      />

      {filteredOrders.length === 0 && <div className='text-center py-8 text-muted-foreground'>No orders match.</div>}
      <OrdersList
        orders={paginatedOrders}
        selectedDate={selectedDate}
        userRole={user?.role}
        paidOrderIdSet={paidOrderIdSet}
        menuMainCategoryById={menuMainCategoryById}
        filterType={filterType}
        onUpdateStatus={updateOrderStatus}
        onCreateNew={handleCreateOrder}
        usersMap={usersMap}
        currentUserId={user?.id}
        onAddItems={(order) => {
          setInventoryShortage(null);
          setAddItemsTarget(order);
        }}
      />

      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-border pt-4">
          <div className="text-sm text-muted-foreground">{t("Showing {value} to {min} of {filteredOrdersCount} orders", { value: ((currentPage - 1) * itemsPerPage) + 1, min: Math.min(currentPage * itemsPerPage, filteredOrders.length), filteredOrdersCount: filteredOrders.length })}</div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="h-8 px-3"
            >
              Previous
            </Button>
            {/* <div className="flex items-center gap-1 ">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                <Button
                  key={page}
                  variant={currentPage === page ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setCurrentPagcleare(page)}
                  className={`h-8 w-8 p-0 ${currentPage === page ? 'bg-primary text-primary-foreground' : ''}`}
                >
                  {page}
                </Button>
              ))}
            </div> */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="h-8 px-3"
            >
              Next
            </Button>
          </div>
        </div>
      )}

      <CreateOrderDialog
        open={showCreateModal || !!addItemsTarget}
        onOpenChange={(open) => {
          if (!open) {
            setShowCreateModal(false);
            setAddItemsTarget(null);
          }
        }}
        menuItems={menuItems}
        userRole={user?.role}
        userId={user?.id}
        existingOrder={addItemsTarget}
        onSuccess={() => {
          setShowCreateModal(false);
          setAddItemsTarget(null);
        }}
        onInventoryInsufficient={setInventoryShortage}
      />
    </div>
  );
};

export default OrderManagement;
