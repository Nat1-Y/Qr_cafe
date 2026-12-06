import React from 'react';
import { ArrowLeftRight } from "@/components/icons";
import PageHeader from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import useInventoryData from '../InventoryManagement/hooks/useInventoryData';
import StockTransferDialog from '../InventoryManagement/components/StockTransferDialog';
import StockTransfersTable from '../InventoryManagement/components/StockTransfersTable';
import OfflineBanner from '@/components/OfflineBanner';

export const StockTransferManagement: React.FC = () => {
  const {
    transfers,
    users,
    transferDialog,
    setTransferDialog,
    transferData,
    setTransferData,
    normalizedItems,
    openTransfer,
    submitTransfer,
    receiveTransfer,
    printTransferReceipts,
    syncStatus,
  } = useInventoryData();

  return (
    <div className="p-4 md:p-8 space-y-6">
      <PageHeader
        title="Move items"
        description="Move items between locations and see past moves."
        actions={
          <div className="flex gap-2">
            <Button onClick={() => openTransfer()} disabled={!syncStatus.online}>
              <ArrowLeftRight />
              Move items
            </Button>
          </div>
        }
      />

      <OfflineBanner online={syncStatus.online} />

      <StockTransfersTable
        transfers={transfers}
        items={normalizedItems}
        showAll
        onReceive={receiveTransfer}
        onPrintReceipts={printTransferReceipts}
      />

      <StockTransferDialog
        transferDialog={transferDialog}
        setTransferDialog={setTransferDialog}
        items={normalizedItems}
        transferData={transferData}
        setTransferData={setTransferData}
        submitTransfer={submitTransfer}
      />
    </div>
  );
};

export default StockTransferManagement;
