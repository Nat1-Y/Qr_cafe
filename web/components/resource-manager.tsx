"use client";

import { useEffect, useState } from "react";
import { PencilIcon, PlusIcon, Trash2Icon } from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/page-header";
import {
  DataTable,
  type Column,
  type DataTableFilter,
  type DateRangeFilter,
} from "@/components/data-table";
import { friendlyError } from "@/lib/errors";

export type { Column, DataTableFilter, DateRangeFilter };

export type Field = {
  key: string;
  label: string;
  type?: "text" | "number" | "password" | "switch" | "select" | "auth";
  options?: { value: string; label: string }[];
  default?: any;
  required?: boolean;
  /** Hide this field when editing an existing row (e.g. password, role). */
  createOnly?: boolean;
};

export function ResourceManager<T extends { id: string }>({
  title,
  description,
  columns,
  fields,
  load,
  create,
  update,
  remove,
  rowActions,
  createLabel = "New",
  editLabel = "Edit",
  searchKeys,
  searchPlaceholder,
  filters,
  dateFilters,
  pageSize,
  stats,
}: {
  title: string;
  description?: string;
  columns: Column<T>[];
  fields?: Field[];
  load: () => Promise<T[]>;
  create?: (body: any) => Promise<any>;
  update?: (id: string, body: any) => Promise<any>;
  remove?: (id: string) => Promise<any>;
  rowActions?: (row: T, reload: () => Promise<void>) => React.ReactNode;
  createLabel?: string;
  editLabel?: string;
  searchKeys?: string[];
  searchPlaceholder?: string;
  filters?: DataTableFilter<T>[];
  dateFilters?: DateRangeFilter<T>[];
  pageSize?: number;
  /** Optional summary cards rendered between the header and the table. */
  stats?: (rows: T[], loading: boolean) => React.ReactNode;
}) {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [authMode, setAuthMode] = useState<"password" | "pin">("password");
  const [editingId, setEditingId] = useState<string | null>(null);
  const visibleFields = (fields ?? []).filter((f) => !(editingId && f.createOnly));

  async function reload() {
    setLoading(true);
    try {
      setRows(await load());
    } catch (e: any) {
      toast.error(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openCreate() {
    const init: Record<string, any> = {};
    fields?.forEach((f) => (init[f.key] = f.default ?? (f.type === "switch" ? true : "")));
    setForm(init);
    setAuthMode("password");
    setEditingId(null);
    setOpen(true);
  }

  function openEdit(row: T) {
    const init: Record<string, any> = {};
    fields?.forEach((f) => {
      if (f.createOnly) return;
      init[f.key] = (row as Record<string, any>)[f.key] ?? f.default ?? (f.type === "switch" ? false : "");
    });
    setForm(init);
    setEditingId(row.id);
    setOpen(true);
  }

  async function submit() {
    try {
      if (editingId) {
        if (!update) return;
        await update(editingId, form);
        toast.success("Saved");
      } else {
        if (!create) return;
        await create(form);
        toast.success("Added");
      }
      setOpen(false);
      await reload();
    } catch (e: any) {
      toast.error(friendlyError(e));
    }
  }

  async function onDelete(id: string) {
    if (!remove || !confirm("Delete this item?")) return;
    try {
      await remove(id);
      toast.success("Deleted");
      await reload();
    } catch (e: any) {
      toast.error(friendlyError(e));
    }
  }

  const canEdit = !!update && !!fields;
  const showActions = !!remove || !!rowActions || canEdit;

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        description={description}
        action={
          create && fields ? (
            <Button onClick={openCreate}>
              <PlusIcon />
              {createLabel}
            </Button>
          ) : undefined
        }
      />

      {stats?.(rows, loading)}

      <DataTable<T>
        columns={columns}
        rows={rows}
        loading={loading}
        searchKeys={searchKeys}
        searchPlaceholder={searchPlaceholder}
        filters={filters}
        dateFilters={dateFilters}
        pageSize={pageSize}
        rowActions={
          showActions
            ? (row) => (
                <>
                  {rowActions?.(row, reload)}
                  {canEdit && (
                    <Button variant="ghost" size="icon" onClick={() => openEdit(row)}>
                      <PencilIcon />
                    </Button>
                  )}
                  {remove && (
                    <Button variant="ghost" size="icon" onClick={() => onDelete(row.id)}>
                      <Trash2Icon className="text-destructive" />
                    </Button>
                  )}
                </>
              )
            : undefined
        }
      />

      {(create || update) && fields && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editingId ? editLabel : createLabel}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              {visibleFields.map((f) => (
                <div key={f.key} className="space-y-2">
                  {f.type === "switch" ? (
                    <div className="flex items-center gap-3">
                      <Switch
                        checked={!!form[f.key]}
                        onCheckedChange={(v) => setForm({ ...form, [f.key]: v })}
                      />
                      <Label>{f.label}</Label>
                    </div>
                  ) : f.type === "auth" ? (
                    <>
                      <Label>{f.label}</Label>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={authMode === "password" ? "default" : "outline"}
                          className="flex-1"
                          onClick={() => {
                            setAuthMode("password");
                            setForm({ ...form, pin: "" });
                          }}>
                          Password
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={authMode === "pin" ? "default" : "outline"}
                          className="flex-1"
                          onClick={() => {
                            setAuthMode("pin");
                            setForm({ ...form, password: "" });
                          }}>
                          4-number PIN
                        </Button>
                      </div>
                      {authMode === "password" ? (
                        <Input
                          type="password"
                          // A new account's password: never fill in the
                          // signed-in owner's saved sign-in here.
                          autoComplete="new-password"
                          placeholder="At least 6 characters"
                          value={form.password ?? ""}
                          onChange={(e) => setForm({ ...form, password: e.target.value })}
                        />
                      ) : (
                        <Input
                          type="tel"
                          inputMode="numeric"
                          maxLength={4}
                          autoComplete="off"
                          placeholder="4-number PIN"
                          value={form.pin ?? ""}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              pin: e.target.value.replace(/\D/g, "").slice(0, 4),
                            })
                          }
                        />
                      )}
                    </>
                  ) : f.type === "select" ? (
                    <>
                      <Label>{f.label}</Label>
                      <select
                        className="h-10 rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50 w-full"
                        value={form[f.key] ?? ""}
                        onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                        <option value="">—</option>
                        {f.options?.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    </>
                  ) : (
                    <>
                      <Label>{f.label}</Label>
                      <Input
                        type={f.type ?? "text"}
                        // Fields here describe someone else (e.g. a new staff
                        // member's username), never the signed-in person.
                        autoComplete="off"
                        value={form[f.key] ?? ""}
                        onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                      />
                    </>
                  )}
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={submit}>Save</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
