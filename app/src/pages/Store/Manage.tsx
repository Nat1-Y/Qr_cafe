import React, { useEffect, useState } from 'react';
import PageHeader from '@/components/layout/PageHeader';
import api from '@/application';
import { SectionCard, StorePage } from '@/components/store/store-cards';
import { manageTools, plural } from '@/components/store/store-theme';
import type { ApiReply } from '@/components/store/store-stock';

export const StoreManage: React.FC = () => {
  const [waiting, setWaiting] = useState(0);

  useEffect(() => {
    api.inventory
      .getTransfers(1, 1)
      .then((res: ApiReply<{ stats?: { sent?: number } }>) => setWaiting(Number(res?.data?.data?.stats?.sent ?? 0)))
      .catch(() => setWaiting(0));
  }, []);

  return (
    <StorePage>
      <PageHeader title="Store management" />
      <nav aria-label="Store tools" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {manageTools.map((tool) => (
          <SectionCard
            key={tool.key}
            link={tool}
            detail={tool.key === 'transfers' && waiting > 0 ? `${plural(waiting, 'move')} to receive` : undefined}
          />
        ))}
      </nav>
    </StorePage>
  );
};

export default StoreManage;
