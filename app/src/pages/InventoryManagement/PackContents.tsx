import React from 'react';
import PageHeader from '@/components/layout/PageHeader';
import OfflineBanner from '@/components/OfflineBanner';
import { StorePage } from '@/components/store/store-cards';
import useInventoryData from './hooks/useInventoryData';
import ItemLinksTab from './components/ItemLinksTab';

export const PackContents: React.FC = () => {
  const { normalizedItems, syncStatus, fetchAll } = useInventoryData({ moves: false });
  return (
    <StorePage>
      <PageHeader title="Pack contents" />
      <OfflineBanner online={syncStatus.online} />
      <ItemLinksTab items={normalizedItems} online={syncStatus.online} onChanged={fetchAll} />
    </StorePage>
  );
};

export default PackContents;
