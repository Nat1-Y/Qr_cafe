"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import { PlusIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { StoreRequests, type StoreRequest } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { useLiveRefresh } from "@/lib/notify/alert-events";
import { EmptyBox, GroupTitle, RequestCard, useRequestActions } from "./request-card";

const FINISHED = new Set(["done", "received", "cancelled"]);

export const REQUEST_PAGES = {
  item: {
    href: "/dashboard/requests/items",
    title: "Item request",
    blurb: "Ask another store for items.",
    newText: "Ask for items",
    todoTitle: "Other stores ask you",
  },
  purchase: {
    href: "/dashboard/requests/purchase",
    title: "Purchase request",
    blurb: "Ask the owner to buy items for your store.",
    newText: "New purchase request",
    todoTitle: "Bought · please receive",
  },
} as const;

/** A storekeeper's page for one kind of request: what waits for them, and their own. */
export function RequestsHub({ kind }: { kind: "item" | "purchase" }) {
  const page = REQUEST_PAGES[kind];
  const [todo, setTodo] = useState<StoreRequest[] | null>(null);
  const [mine, setMine] = useState<StoreRequest[] | null>(null);

  const reload = useCallback(async () => {
    try {
      const [t, m] = await Promise.all([StoreRequests.list("todo", kind), StoreRequests.list("mine", kind)]);
      setTodo(t);
      setMine(m);
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }, [kind]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load when the page opens
    reload();
  }, [reload]);
  // New requests show up by themselves (alert or every 30 s).
  const quiet = useCallback(async () => {
    try {
      const [t, m] = await Promise.all([StoreRequests.list("todo", kind), StoreRequests.list("mine", kind)]);
      setTodo(t);
      setMine(m);
    } catch {
      // keep what we have
    }
  }, [kind]);
  useLiveRefresh(quiet);

  const { actions, dialog } = useRequestActions(reload);
  const open = (mine ?? []).filter((r) => !FINISHED.has(r.status));
  // Sent back first: those need the storekeeper.
  open.sort((a, b) => Number(b.status === "sent_back") - Number(a.status === "sent_back"));

  return (
    <div className="space-y-8">
      <PageHeader
        title={page.title}
        description={page.blurb}
        action={
          <Button size="lg" asChild>
            <Link href={`${page.href}/new`}>
              <PlusIcon />
              {page.newText}
            </Link>
          </Button>
        }
      />

      {todo === null || mine === null ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Skeleton className="h-56 rounded-card" />
          <Skeleton className="h-56 rounded-card" />
        </div>
      ) : (
        <>
          {todo.length > 0 && (
            <section className="space-y-3">
              <GroupTitle title={page.todoTitle} count={todo.length} />
              <div className="grid gap-5 lg:grid-cols-2">
                {todo.map((r) => (
                  <RequestCard key={r.id} r={r} actions={actions} />
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <GroupTitle title="My requests" />
            {open.length === 0 ? (
              <EmptyBox text="Nothing waiting. Finished requests are in History & report." />
            ) : (
              <div className="grid gap-5 lg:grid-cols-2">
                {open.map((r) => (
                  <RequestCard key={r.id} r={r} actions={actions} showWho={false} editHref={`${page.href}/new?edit=${r.id}`} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
      {dialog}
    </div>
  );
}
