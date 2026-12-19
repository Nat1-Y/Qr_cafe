"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  AlertTriangleIcon,
  BanknoteIcon,
  CheckCircle2Icon,
  CopyIcon,
  Loader2Icon,
  RefreshCwIcon,
  ShieldCheckIcon,
  Trash2Icon,
  UploadIcon,
  XCircleIcon,
} from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { readReceipt } from "@/lib/read-receipt";
import { receiptNumberMissing } from "@/lib/receipt-text";
import type { TransferMethod } from "@/lib/customer/api";
import { cn } from "@/lib/utils";

// Drop a pile of transfer screenshots. Each one's QR code or printed number is
// read here in the browser, then the server looks it up with the bank
// (receipt-checks.service.ts).

const BANK: Record<TransferMethod, { name: string; hint: string }> = {
  telebirr: { name: "telebirr", hint: "Transaction number, like CHU8KX3A1B" },
  cbe: { name: "CBE", hint: "Reference (starts with FT) or receipt link" },
  boa: { name: "Bank of Abyssinia", hint: "Reference (starts with FT)" },
  awash: { name: "Awash Bank", hint: "Receipt link (awashpay.awashbank.com/…)" },
  dashen: { name: "Dashen Bank", hint: "Transaction Reference, like 173WDTS2631301Yz" },
};
const BANKS = Object.keys(BANK) as TransferMethod[];

/** Bank calls at a time: the banks' receipt pages are slow, and shouldn't be flooded. */
const PARALLEL = 3;
const MAX_FILES = 100;

type Phase =
  | "reading"
  | "waiting"
  | "checking"
  | "needs-input"
  | "valid"
  | "duplicate"
  | "failed";

type Row = {
  id: string;
  file: File;
  url: string;
  fingerprint: string;
  phase: Phase;
  method: TransferMethod | null;
  reference: string;
  /** Other OCR readings to try when the bank has no payment for `reference`. */
  candidates?: string[];
  reason?: string;
  retry?: boolean;
  amount?: number | null;
  paidAt?: string | null;
  payer?: string | null;
  dupOf?: string;
};

export type CheckResult =
  | { status: "valid"; method: TransferMethod; reference: string; amount: number; paid_at: string; payer: string | null }
  | {
      status: "duplicate";
      method: TransferMethod;
      reference: string;
      reason: string;
      amount: number | null;
      paid_at: string | null;
      first_checked_at: string | null;
      first_file_name: string | null;
    }
  | {
      status: "failed";
      method: TransferMethod | null;
      reference: string | null;
      reason: string;
      retry: boolean;
      amount?: number | null;
    };

type Show = "all" | "valid" | "duplicate" | "failed";
type WaiterShow = "all" | "passed" | "failed";

async function fingerprintOf(file: File): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return `${file.name}|${file.size}|${file.lastModified}`;
  const hash = await subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

function txKey(method: TransferMethod, reference: string): string {
  const r = reference.trim();
  return `${method}:${method === "cbe" || method === "awash" ? r : r.toUpperCase()}`;
}

const when = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : null;

let nextId = 0;

export function CheckReceiptsBoard({
  title = "Check receipts",
  description,
  check,
  banner,
  className,
  headerAction,
  simple = false,
}: {
  title?: string;
  description: string;
  check: (body: { method: TransferMethod; reference: string; file_name: string }) => Promise<CheckResult>;
  banner?: ReactNode;
  className?: string;
  headerAction?: ReactNode;
  /** Waiters see Passed or Failed only: no totals cards. */
  simple?: boolean;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [show, setShow] = useState<Show>("all");
  const [waiterShow, setWaiterShow] = useState<WaiterShow>("all");
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const rowsRef = useRef<Row[]>([]);
  const running = useRef(0);

  const update = (id: string, patch: Partial<Row>) => {
    rowsRef.current = rowsRef.current.map((r) => (r.id === id ? { ...r, ...patch } : r));
    // A copy of this screenshot or transaction should keep the same amount.
    if (patch.amount != null) {
      const src = rowsRef.current.find((r) => r.id === id);
      if (src) {
        rowsRef.current = rowsRef.current.map((r) =>
          r.phase === "duplicate" &&
          r.amount == null &&
          (r.dupOf === src.file.name || (src.method && r.method === src.method && r.reference && r.reference === src.reference))
            ? { ...r, amount: patch.amount, paidAt: patch.paidAt ?? r.paidAt }
            : r,
        );
      }
    }
    setRows(rowsRef.current);
  };

  useEffect(() => () => rowsRef.current.forEach((r) => URL.revokeObjectURL(r.url)), []);

  const pump = () => {
    for (const { id } of rowsRef.current.filter((r) => r.phase === "waiting")) {
      if (running.current >= PARALLEL) return;
      const next = rowsRef.current.find((r) => r.id === id);
      if (next?.phase !== "waiting") continue;
      const key = txKey(next.method!, next.reference);
      const twin = rowsRef.current.find(
        (r) => r.id !== next.id && r.method && (r.phase === "valid" || r.phase === "checking") && txKey(r.method, r.reference) === key,
      );
      if (twin?.phase === "valid") {
        update(next.id, {
          phase: "duplicate",
          reason: "The same transaction is in this pile twice.",
          dupOf: twin.file.name,
          amount: twin.amount,
          paidAt: twin.paidAt,
        });
        continue;
      }
      if (twin) continue;
      running.current++;
      update(next.id, { phase: "checking" });
      void runCheck(next).finally(() => {
        running.current--;
        pump();
      });
    }
  };

  const runCheck = async (row: Row) => {
    const refs = row.candidates?.length ? row.candidates : [row.reference];
    try {
      let r: CheckResult | null = null;
      let used = row.reference;
      for (const reference of refs) {
        used = reference;
        r = await check({ method: row.method!, reference, file_name: row.file.name });
        if (r.status !== "failed" || !receiptNumberMissing(r.reason)) break;
      }
      if (!r) return;
      if (r.status === "valid") {
        update(row.id, { phase: "valid", reference: r.reference, amount: r.amount, paidAt: r.paid_at, payer: r.payer, reason: undefined });
      } else if (r.status === "duplicate") {
        const twin = rowsRef.current.find((x) => x.id !== row.id && x.phase === "valid" && x.method === r.method && x.reference === r.reference);
        update(row.id, {
          phase: "duplicate",
          reference: r.reference,
          reason: twin ? "The same transaction is in this pile twice." : r.reason,
          dupOf: twin?.file.name ?? r.first_file_name ?? undefined,
          amount: r.amount ?? twin?.amount,
          paidAt: r.paid_at ?? twin?.paidAt,
          payer: undefined,
        });
      } else {
        update(row.id, {
          phase: "failed",
          reason: r.reason,
          retry: r.retry,
          reference: r.reference ?? used,
          amount: r.amount ?? null,
        });
      }
    } catch (e) {
      const status = typeof e === "object" && e && "response" in e ? Number((e as { response?: { status?: number } }).response?.status) : 0;
      const reason =
        status === 401
          ? "Please sign in again, then send this receipt."
          : friendlyError(e, "Couldn't check this receipt.");
      update(row.id, { phase: "failed", reason, retry: true });
    }
  };

  const addFiles = async (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) {
      toast.error("Choose screenshots or photos (JPG, PNG or WebP).");
      return;
    }
    const room = MAX_FILES - rowsRef.current.length;
    if (room <= 0) {
      toast.error(`Up to ${MAX_FILES} receipts at a time. Clear the list first.`);
      return;
    }
    if (files.length > room) toast.warning(`Only the first ${room} were added (up to ${MAX_FILES} at a time).`);
    const fresh: Row[] = files.slice(0, room).map((file) => ({
      id: `r${nextId++}`,
      file,
      url: URL.createObjectURL(file),
      fingerprint: "",
      phase: "reading",
      method: null,
      reference: "",
    }));
    rowsRef.current = [...rowsRef.current, ...fresh];
    setRows(rowsRef.current);
    setShow("all");
    setWaiterShow("all");

    for (const row of fresh) {
      const fingerprint = await fingerprintOf(row.file);
      const same = rowsRef.current.find((r) => r.id !== row.id && r.fingerprint === fingerprint);
      if (same) {
        update(row.id, {
          fingerprint,
          phase: "duplicate",
          reason: "The same screenshot is in this pile twice.",
          dupOf: same.file.name,
          amount: same.amount,
          paidAt: same.paidAt,
        });
        continue;
      }
      update(row.id, { fingerprint });
      const read = await readReceipt(row.file);
      if (read?.reference) {
        update(row.id, {
          phase: "waiting",
          method: read.method,
          reference: read.candidates[0] ?? read.reference,
          candidates: read.candidates,
        });
        pump();
      } else {
        update(row.id, {
          phase: "needs-input",
          method: read?.method ?? null,
          reason: read
            ? `A ${BANK[read.method].name} receipt: type its reference.`
            : "We couldn't read this receipt. Choose the bank and type the reference.",
        });
      }
    }
  };

  const submitTyped = (row: Row, method: TransferMethod, reference: string) => {
    if (!reference.trim()) return;
    update(row.id, { phase: "waiting", method, reference: reference.trim(), reason: undefined });
    pump();
  };

  const retry = (row: Row) => {
    if (!row.method || !row.reference) {
      update(row.id, { phase: "needs-input", reason: "Choose the bank and type the reference." });
      return;
    }
    update(row.id, { phase: "waiting", reason: undefined });
    pump();
  };

  const remove = (row: Row) => {
    URL.revokeObjectURL(row.url);
    rowsRef.current = rowsRef.current.filter((r) => r.id !== row.id);
    setRows(rowsRef.current);
  };

  const clearAll = () => {
    if (rowsRef.current.some((r) => r.phase === "checking")) {
      toast.error("Wait for the checks to finish.");
      return;
    }
    rowsRef.current.forEach((r) => URL.revokeObjectURL(r.url));
    rowsRef.current = [];
    setRows([]);
  };

  const counts = useMemo(() => {
    const c = { valid: 0, duplicate: 0, failed: 0, busy: 0, validTotal: 0, duplicateTotal: 0, failedTotal: 0 };
    for (const r of rows) {
      if (r.phase === "valid") {
        c.valid++;
        c.validTotal += r.amount ?? 0;
      } else if (r.phase === "duplicate") {
        c.duplicate++;
        c.duplicateTotal += r.amount ?? 0;
      } else if (r.phase === "failed" || r.phase === "needs-input") {
        c.failed++;
        if (r.phase === "failed") c.failedTotal += r.amount ?? 0;
      } else c.busy++;
    }
    return c;
  }, [rows]);

  const passed = counts.valid;
  const waiterFailed = counts.duplicate + counts.failed;
  const shown = rows.filter((r) => {
    if (simple) {
      if (waiterShow === "all") return true;
      if (waiterShow === "passed") return r.phase === "valid";
      return r.phase === "duplicate" || r.phase === "failed" || r.phase === "needs-input";
    }
    if (show === "all") return true;
    if (show === "failed") return r.phase === "failed" || r.phase === "needs-input";
    return r.phase === show;
  });

  return (
    <div className={cn("mx-auto max-w-4xl space-y-6 pt-2", className)}>
      <PageHeader
        title={title}
        description={description}
        action={
          <>
            {headerAction}
            {rows.length > 0 ? (
              <>
                <Button variant="outline" onClick={clearAll}>
                  <Trash2Icon /> Clear list
                </Button>
                <Button onClick={() => fileRef.current?.click()}>
                  <UploadIcon /> Add more
                </Button>
              </>
            ) : null}
          </>
        }
      />

      {banner}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void addFiles(e.dataTransfer.files);
        }}
        className={cn(
          "flex w-full flex-col items-center gap-2 rounded-card border-2 border-dashed bg-card px-6 text-center shadow-soft transition-colors",
          rows.length ? "py-6" : "py-14",
          dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/50",
        )}>
        <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
          <UploadIcon className="size-6" />
        </span>
        <span className="font-semibold">Drop receipt screenshots here, or tap to choose</span>
        <span className="text-sm text-muted-foreground">
          telebirr, CBE, Bank of Abyssinia, Awash and Dashen · up to {MAX_FILES} at a time
        </span>
      </button>

      {rows.length > 0 && (
        <>
          {!simple && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
              <StoreStat label="Valid" value={counts.valid} icon={CheckCircle2Icon} tone={tones.mint} />
              <StoreStat label="Valid total" value={formatETB(counts.validTotal)} icon={ShieldCheckIcon} tone={tones.sea} />
              <StoreStat label="Duplicates" value={counts.duplicate} icon={CopyIcon} tone={tones.sun} />
              <StoreStat label="Duplicate total" value={formatETB(counts.duplicateTotal)} icon={BanknoteIcon} tone={tones.peach} />
              <StoreStat label="Failed" value={counts.failed} icon={XCircleIcon} tone={tones.rose} />
              <StoreStat label="Failed total" value={formatETB(counts.failedTotal)} icon={BanknoteIcon} tone={tones.berry} />
            </div>
          )}

          {counts.busy > 0 && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" /> Checking {counts.busy} more…
            </p>
          )}

          {simple ? (
            <Segmented<WaiterShow>
              aria-label="Which receipts"
              value={waiterShow}
              onChange={setWaiterShow}
              options={[
                { value: "all", label: `All (${rows.length})` },
                { value: "passed", label: `Passed (${passed})` },
                { value: "failed", label: `Failed (${waiterFailed})` },
              ]}
            />
          ) : (
            <Segmented<Show>
              aria-label="Which receipts"
              value={show}
              onChange={setShow}
              options={[
                { value: "all", label: `All (${rows.length})` },
                { value: "valid", label: `Valid (${counts.valid})` },
                { value: "duplicate", label: `Duplicates (${counts.duplicate})` },
                { value: "failed", label: `Failed (${counts.failed})` },
              ]}
            />
          )}

          <div className="space-y-2">
            {shown.length === 0 ? (
              <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">Nothing here.</p>
            ) : (
              shown.map((row) => (
                <ReceiptRow key={row.id} row={row} simple={simple} onTyped={submitTyped} onRetry={retry} onRemove={remove} />
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

function StatusBadge({ phase, simple }: { phase: Phase; simple?: boolean }) {
  switch (phase) {
    case "valid":
      return (
        <Badge variant="success">
          <CheckCircle2Icon className="size-3.5" /> {simple ? "Passed" : "Valid"}
        </Badge>
      );
    case "duplicate":
      return simple ? (
        <Badge variant="destructive">
          <XCircleIcon className="size-3.5" /> Failed
        </Badge>
      ) : (
        <Badge variant="warning">
          <CopyIcon className="size-3.5" /> Duplicate
        </Badge>
      );
    case "failed":
      return (
        <Badge variant="destructive">
          <XCircleIcon className="size-3.5" /> Failed
        </Badge>
      );
    case "needs-input":
      return (
        <Badge variant="destructive">
          <AlertTriangleIcon className="size-3.5" /> Can&apos;t read
        </Badge>
      );
    default:
      return (
        <Badge variant="muted">
          <Loader2Icon className="size-3.5 animate-spin" />
          {phase === "reading" ? "Reading" : phase === "waiting" ? "Waiting" : "Checking"}
        </Badge>
      );
  }
}

function ReceiptRow({
  row,
  simple,
  onTyped,
  onRetry,
  onRemove,
}: {
  row: Row;
  simple?: boolean;
  onTyped: (row: Row, method: TransferMethod, reference: string) => void;
  onRetry: (row: Row) => void;
  onRemove: (row: Row) => void;
}) {
  const [method, setMethod] = useState<TransferMethod>(row.method ?? "telebirr");
  const [typed, setTyped] = useState("");
  const busy = row.phase === "reading" || row.phase === "waiting" || row.phase === "checking";
  const isLink = row.reference.startsWith("http");

  return (
    <div
      className={cn(
        "flex gap-3 rounded-card bg-card p-3 shadow-soft sm:gap-4",
        row.phase === "valid" && "ring-1 ring-success/30",
        row.phase === "duplicate" && (simple ? "ring-1 ring-destructive/30" : "ring-1 ring-warning/40"),
        (row.phase === "failed" || row.phase === "needs-input") && "ring-1 ring-destructive/30",
      )}>
      <a href={row.url} target="_blank" rel="noreferrer" className="shrink-0" title="Open the screenshot">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL */}
        <img src={row.url} alt="" className="size-16 rounded-xl bg-muted object-cover sm:size-20" />
      </a>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge phase={row.phase} simple={simple} />
          {row.method && <span className="text-sm font-medium">{BANK[row.method].name}</span>}
          {row.amount != null && <span className="text-sm font-semibold tabular-nums">{formatETB(row.amount)}</span>}
          {row.paidAt && <span className="text-xs text-muted-foreground">paid {when(row.paidAt)}</span>}
        </div>
        <p className="truncate text-xs text-muted-foreground" title={row.file.name}>
          {row.file.name}
          {row.reference && !isLink && (
            <>
              {" "}
              · <span className="font-mono">{row.reference}</span>
            </>
          )}
          {row.payer && <> · from {row.payer}</>}
        </p>
        {row.reason && (
          <p className={cn("text-sm", row.phase === "duplicate" && !simple ? "text-warning" : "text-destructive")}>
            {row.reason}
            {row.dupOf && <span className="text-muted-foreground"> (first: {row.dupOf})</span>}
          </p>
        )}
        {row.phase === "needs-input" && (
          <form
            className="flex flex-wrap items-center gap-2 pt-1"
            onSubmit={(e) => {
              e.preventDefault();
              onTyped(row, method, typed);
            }}>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as TransferMethod)}
              aria-label="Bank"
              className="h-9 rounded-full border border-input bg-background px-3 text-sm">
              {BANKS.map((b) => (
                <option key={b} value={b}>
                  {BANK[b].name}
                </option>
              ))}
            </select>
            <Input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={BANK[method].hint}
              aria-label="Reference"
              className="h-9 min-w-0 flex-1 sm:min-w-56"
            />
            <Button type="submit" size="sm" disabled={!typed.trim()}>
              Check
            </Button>
          </form>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {row.phase === "failed" && (
          <Button variant="ghost" size="sm" onClick={() => onRetry(row)} title="Check again">
            <RefreshCwIcon /> Retry
          </Button>
        )}
        {!busy && (
          <Button variant="ghost" size="icon" onClick={() => onRemove(row)} aria-label="Remove from the list">
            <Trash2Icon />
          </Button>
        )}
      </div>
    </div>
  );
}
