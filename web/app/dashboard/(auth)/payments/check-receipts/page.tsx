"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  AlertTriangleIcon,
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
import { apiFetch } from "@/lib/api";
import { getUser } from "@/lib/auth";
import { isAllAccessRole } from "@/lib/permissions";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { readReceiptQr } from "@/lib/receipt-qr";
import type { TransferMethod } from "@/lib/customer/api";
import { cn } from "@/lib/utils";
import { useIsClient } from "@/hooks/use-is-client";

// Daily work › Check receipts (owner only). The owner drops a pile of
// transfer screenshots at once. Each one's QR code is read here in the
// browser (as on the guest's pay-by-transfer page), then the server looks it
// up with the bank (backend receipt-checks.service.ts) and says:
//   valid     — real, completed, paid into the café's account, within 24 hours;
//   duplicate — the same screenshot or transaction twice in this pile, or
//               checked before, or already used to pay a guest's QR order;
//   failed    — anything else, with the reason.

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
  | "reading" // looking for the QR code
  | "waiting" // queued for the bank check
  | "checking"
  | "needs-input" // no readable QR code: the owner types the reference
  | "valid"
  | "duplicate"
  | "failed";

type Row = {
  id: string;
  file: File;
  url: string;
  /** Same bytes = same screenshot. */
  fingerprint: string;
  phase: Phase;
  method: TransferMethod | null;
  reference: string;
  reason?: string;
  retry?: boolean;
  amount?: number | null;
  paidAt?: string | null;
  payer?: string | null;
  /** For duplicates: what it duplicates. */
  dupOf?: string;
};

type CheckResult =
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
  | { status: "failed"; method: TransferMethod | null; reference: string | null; reason: string; retry: boolean };

type Show = "all" | "valid" | "duplicate" | "failed";

async function fingerprintOf(file: File): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  // Only on https or localhost; elsewhere the name, size and date have to do.
  if (!subtle) return `${file.name}|${file.size}|${file.lastModified}`;
  const hash = await subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The same transaction, however it was written (links keep their case). */
function txKey(method: TransferMethod, reference: string): string {
  const r = reference.trim();
  return `${method}:${method === "cbe" || method === "awash" ? r : r.toUpperCase()}`;
}

const when = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : null;

let nextId = 0;

export default function CheckReceiptsPage() {
  const isClient = useIsClient();
  const isOwner = isClient && isAllAccessRole(getUser()?.role);

  const [rows, setRows] = useState<Row[]>([]);
  const [show, setShow] = useState<Show>("all");
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // The live list, for the queue (state updates are async).
  const rowsRef = useRef<Row[]>([]);
  const running = useRef(0);

  const update = (id: string, patch: Partial<Row>) => {
    rowsRef.current = rowsRef.current.map((r) => (r.id === id ? { ...r, ...patch } : r));
    setRows(rowsRef.current);
  };

  // Free the thumbnails when leaving the page.
  useEffect(() => () => rowsRef.current.forEach((r) => URL.revokeObjectURL(r.url)), []);

  /** Start bank checks for queued rows, a few at a time. */
  const pump = () => {
    for (const { id } of rowsRef.current.filter((r) => r.phase === "waiting")) {
      if (running.current >= PARALLEL) return;
      const next = rowsRef.current.find((r) => r.id === id);
      if (next?.phase !== "waiting") continue;
      // The same transaction earlier in the pile: a duplicate, no need to ask the bank.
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
      if (twin) continue; // wait for the first copy's answer (pump runs again when it comes)
      running.current++;
      update(next.id, { phase: "checking" });
      void check(next).finally(() => {
        running.current--;
        pump();
      });
    }
  };

  const check = async (row: Row) => {
    try {
      const res = await apiFetch<{ data: CheckResult }>("/receipt-checks", {
        method: "POST",
        body: JSON.stringify({ method: row.method, reference: row.reference, file_name: row.file.name }),
      });
      const r = res.data;
      if (r.status === "valid") {
        update(row.id, { phase: "valid", reference: r.reference, amount: r.amount, paidAt: r.paid_at, payer: r.payer, reason: undefined });
      } else if (r.status === "duplicate") {
        // Checked a moment ago in this same pile, under another link for the same transaction?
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
        update(row.id, { phase: "failed", reason: r.reason, retry: r.retry, reference: r.reference ?? row.reference });
      }
    } catch (e) {
      update(row.id, { phase: "failed", reason: friendlyError(e, "Couldn't check this receipt."), retry: true });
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

    // Read the QR codes one by one (it's heavy work for the phone or laptop).
    for (const row of fresh) {
      const fingerprint = await fingerprintOf(row.file);
      const same = rowsRef.current.find((r) => r.id !== row.id && r.fingerprint === fingerprint);
      if (same) {
        update(row.id, { fingerprint, phase: "duplicate", reason: "The same screenshot is in this pile twice.", dupOf: same.file.name });
        continue;
      }
      update(row.id, { fingerprint });
      const qr = await readReceiptQr(row.file);
      if (qr?.reference) {
        update(row.id, { phase: "waiting", method: qr.method, reference: qr.reference });
        pump();
      } else {
        update(row.id, {
          phase: "needs-input",
          method: qr?.method ?? null,
          reason: qr
            ? `A ${BANK[qr.method].name} receipt: type its reference.`
            : "No receipt QR code found. Choose the bank and type the reference.",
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
    const c = { valid: 0, duplicate: 0, failed: 0, busy: 0, validTotal: 0 };
    for (const r of rows) {
      if (r.phase === "valid") {
        c.valid++;
        c.validTotal += r.amount ?? 0;
      } else if (r.phase === "duplicate") c.duplicate++;
      else if (r.phase === "failed" || r.phase === "needs-input") c.failed++;
      else c.busy++;
    }
    return c;
  }, [rows]);

  const shown = rows.filter((r) => {
    if (show === "all") return true;
    if (show === "failed") return r.phase === "failed" || r.phase === "needs-input";
    return r.phase === show;
  });

  if (isClient && !isOwner) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 pt-2">
        <PageHeader title="Check receipts" />
        <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">Only the owner can check receipts.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <PageHeader
        title="Check receipts"
        description="Drop many transfer screenshots at once. Each one is checked with its bank: real, paid to your account, and from the last 24 hours."
        action={
          rows.length > 0 ? (
            <>
              <Button variant="outline" onClick={clearAll}>
                <Trash2Icon /> Clear list
              </Button>
              <Button onClick={() => fileRef.current?.click()}>
                <UploadIcon /> Add more
              </Button>
            </>
          ) : null
        }
      />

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
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            <StoreStat label="Valid" value={counts.valid} icon={CheckCircle2Icon} tone={tones.mint} />
            <StoreStat label="Valid total" value={formatETB(counts.validTotal)} icon={ShieldCheckIcon} tone={tones.sea} />
            <StoreStat label="Duplicates" value={counts.duplicate} icon={CopyIcon} tone={tones.sun} />
            <StoreStat label="Failed" value={counts.failed} icon={XCircleIcon} tone={tones.rose} />
          </div>

          {counts.busy > 0 && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" /> Checking {counts.busy} more…
            </p>
          )}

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

          <div className="space-y-2">
            {shown.length === 0 ? (
              <p className="rounded-card bg-card p-8 text-center text-muted-foreground shadow-soft">Nothing here.</p>
            ) : (
              shown.map((row) => (
                <ReceiptRow key={row.id} row={row} onTyped={submitTyped} onRetry={retry} onRemove={remove} />
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

function StatusBadge({ phase }: { phase: Phase }) {
  switch (phase) {
    case "valid":
      return (
        <Badge variant="success">
          <CheckCircle2Icon className="size-3.5" /> Valid
        </Badge>
      );
    case "duplicate":
      return (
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
  onTyped,
  onRetry,
  onRemove,
}: {
  row: Row;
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
        row.phase === "duplicate" && "ring-1 ring-warning/40",
        (row.phase === "failed" || row.phase === "needs-input") && "ring-1 ring-destructive/30",
      )}>
      <a href={row.url} target="_blank" rel="noreferrer" className="shrink-0" title="Open the screenshot">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL */}
        <img src={row.url} alt="" className="size-16 rounded-xl bg-muted object-cover sm:size-20" />
      </a>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge phase={row.phase} />
          {row.method && <span className="text-sm font-medium">{BANK[row.method].name}</span>}
          {row.amount != null && <span className="text-sm font-semibold tabular-nums">{formatETB(row.amount)}</span>}
          {row.paidAt && <span className="text-xs text-muted-foreground">paid {when(row.paidAt)}</span>}
        </div>
        <p className="truncate text-xs text-muted-foreground" title={row.file.name}>
          {row.file.name}
          {row.reference && !isLink && <> · <span className="font-mono">{row.reference}</span></>}
          {row.payer && <> · from {row.payer}</>}
        </p>
        {row.reason && (
          <p className={cn("text-sm", row.phase === "duplicate" ? "text-warning" : "text-destructive")}>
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
