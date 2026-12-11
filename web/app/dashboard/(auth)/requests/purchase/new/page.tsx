"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { ArrowLeftIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { RequestForm } from "@/components/requests/request-form";
import { REQUEST_PAGES } from "@/components/requests/requests-hub";

const page = REQUEST_PAGES.purchase;

function NewRequest() {
  const editId = useSearchParams().get("edit");
  return (
    <div className="space-y-6">
      <Link
        href={page.href}
        className="inline-flex h-9 items-center gap-2 rounded-full bg-card px-4 text-sm font-semibold text-muted-foreground shadow-soft hover:text-foreground">
        <ArrowLeftIcon className="size-4" />
        {page.title}
      </Link>
      <PageHeader title={editId ? "Fix and send again" : "New purchase request"} />
      <RequestForm key={editId ?? "new"} kind="purchase" editId={editId} backHref={page.href} />
    </div>
  );
}

// Reading ?edit= needs a Suspense boundary around the page.
export default function NewRequestPage() {
  return (
    <Suspense>
      <NewRequest />
    </Suspense>
  );
}
