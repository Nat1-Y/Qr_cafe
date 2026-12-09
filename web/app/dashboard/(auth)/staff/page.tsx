"use client";

import { useState } from "react";
import Link from "next/link";
import { PlusIcon, UploadIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/page-header";
import { StaffAccounts } from "@/components/staff/staff-accounts";
import { StaffActivity } from "@/components/staff/staff-activity";
import { StaffPenalties } from "@/components/staff/staff-penalties";

export default function StaffPage() {
  const [tab, setTab] = useState("accounts");
  const [addOpen, setAddOpen] = useState(false);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff"
        description="Everyone who works here. Each person signs in with a 4-number PIN."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" asChild>
              <Link href="/dashboard/staff/bulk-import">
                <UploadIcon />
                Add many
              </Link>
            </Button>
            <Button
              onClick={() => {
                setTab("accounts");
                setAddOpen(true);
              }}>
              <PlusIcon />
              Add staff
            </Button>
          </div>
        }
      />
      <Tabs value={tab} onValueChange={setTab} className="space-y-5">
        <TabsList>
          <TabsTrigger value="accounts">People</TabsTrigger>
          <TabsTrigger value="activity">Sales</TabsTrigger>
          <TabsTrigger value="penalties">Warnings & fines</TabsTrigger>
        </TabsList>
        <TabsContent value="accounts">
          <StaffAccounts addOpen={addOpen} onAddOpenChange={setAddOpen} />
        </TabsContent>
        <TabsContent value="activity">
          <StaffActivity />
        </TabsContent>
        <TabsContent value="penalties">
          <StaffPenalties />
        </TabsContent>
      </Tabs>
    </div>
  );
}
