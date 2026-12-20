"use client";

import { tn } from "@/lib/i18n";
import { t } from "@/lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DownloadIcon,
  FileUpIcon,
  Loader2Icon,
  UploadIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  XCircleIcon,
} from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/page-header";
import { Inventory, StockLocations } from "@/lib/resources";
import { downloadFile } from "@/lib/bulk-import";
import {
  CSV_TEMPLATE,
  JSON_TEMPLATE,
  InventoryValidationContext,
  ParsedInventoryRow,
  ParseResult,
  parseInventoryFile,
  rowToInventoryPayload,
} from "@/lib/inventory-import";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";

export default function BulkInventoryImportPage() {
  const router = useRouter();
  const [format, setFormat] = useState<"csv" | "json">("csv");
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const ctxRef = useRef<InventoryValidationContext>({
    locationsByName: new Map(),
    existingNames: new Set(),
  });

  // Load existing item names + locations so we can flag duplicates / unknown
  // locations and resolve the `location` column to an id.
  useEffect(() => {
    Promise.all([Inventory.list(), StockLocations.list()])
      .then(([items, locs]) => {
        ctxRef.current = {
          existingNames: new Set(
            (items as { name?: string }[])
              .map((i) => String(i?.name || "").trim().toLowerCase())
              .filter(Boolean),
          ),
          locationsByName: new Map(
            (locs as { id: string; name?: string }[])
              .filter((l) => l?.name)
              .map((l) => [String(l.name).trim().toLowerCase(), l.id]),
          ),
        };
      })
      .catch(() => {
        /* non-fatal — validation just won't resolve locations */
      });
  }, []);

  function runParse(text: string, fmt: "csv" | "json") {
    if (!text.trim()) {
      setResult(null);
      return;
    }
    setResult(parseInventoryFile(text, fmt, ctxRef.current));
  }

  const detectFormat = (name: string): "csv" | "json" =>
    name.toLowerCase().endsWith(".json") ? "json" : "csv";

  async function handleFile(file: File) {
    const text = await file.text();
    const fmt = detectFormat(file.name);
    setFormat(fmt);
    setRawText(text);
    setFileName(file.name);
    runParse(text, fmt);
  }

  function handleTextChange(text: string) {
    setRawText(text);
    setFileName(null);
    runParse(text, format);
  }

  function handleFormatChange(fmt: "csv" | "json") {
    setFormat(fmt);
    runParse(rawText, fmt);
  }

  const validRows = useMemo(
    () => result?.rows.filter((r) => r.errors.length === 0) ?? [],
    [result],
  );
  const errorCount = useMemo(
    () => result?.rows.filter((r) => r.errors.length > 0).length ?? 0,
    [result],
  );
  const warningCount = useMemo(
    () =>
      result?.rows.filter((r) => r.errors.length === 0 && r.warnings.length > 0)
        .length ?? 0,
    [result],
  );

  async function handleImport() {
    if (validRows.length === 0) {
      toast.error("No rows are ready to add. Fix the file and try again.");
      return;
    }
    setSubmitting(true);
    try {
      await Inventory.bulkSync(validRows.map(rowToInventoryPayload));
      toast.success(
        `Added ${validRows.length} item${validRows.length === 1 ? "" : "s"}.`,
      );
      router.push("/dashboard/store/locations");
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't add the items. Please try again."));
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setRawText("");
    setFileName(null);
    setResult(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Add many items" />

      {/* Step 1 — example file + upload */}
      <section className="space-y-4 rounded-card bg-card p-5 shadow-soft sm:p-6">
        <StepTitle n={1} tone={tones.sky} title="Fill in the example file and upload it" />

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadFile("inventory-template.csv", CSV_TEMPLATE, "text/csv")}>
            <DownloadIcon />
            Example CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadFile("inventory-template.json", JSON_TEMPLATE, "application/json")}>
            <DownloadIcon />
            Example JSON
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {COLUMNS.map((c) => (
            <span
              key={c.key}
              className={cn(
                "rounded-full px-2.5 py-1",
                c.must ? "bg-[#e4f1fe] font-semibold text-[#0b72d0]" : "bg-muted text-muted-foreground",
              )}>
              <code className="font-mono">{c.key}</code> · {c.label}
              {c.must && " (must have)"}
            </span>
          ))}
        </div>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file) handleFile(file);
          }}
          className="flex flex-col items-center justify-center gap-2 rounded-card bg-[#fdf5d9] px-6 py-8 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-[#b07a00] text-white">
            <FileUpIcon className="size-6" />
          </span>
          <p className="text-sm font-semibold text-foreground">{fileName ?? "Drop a .csv or .json file here"}</p>
          <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
            <UploadIcon />
            Choose file
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile(file);
            }}
          />
        </div>

        {/* Paste instead of a file */}
        <details className="rounded-2xl bg-muted/40">
          <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium">Or paste the data</summary>
          <div className="space-y-2 px-4 pb-4">
            <div className="flex gap-2">
              {(["csv", "json"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => handleFormatChange(fmt)}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                    format === fmt ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground",
                  )}>
                  {fmt.toUpperCase()}
                </button>
              ))}
            </div>
            <Textarea
              value={rawText}
              onChange={(e) => handleTextChange(e.target.value)}
              placeholder={format === "csv" ? CSV_TEMPLATE : JSON_TEMPLATE}
              rows={6}
              className="font-mono"
            />
          </div>
        </details>
      </section>

      {/* Step 2 — check */}
      {result && (
        <section className="space-y-4 rounded-card bg-card p-5 shadow-soft sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <StepTitle n={2} tone={tones.mint} title="Check and add" />
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="rounded-full bg-[#e1f6ee] px-3 py-1 text-[#17855c]">{t("{validRowsCount} ready", { validRowsCount: validRows.length })}</span>
              {warningCount > 0 && (
                <span className="rounded-full bg-[#fdf1d6] px-3 py-1 text-[#a46800]">{t("{warningCount} to check", { warningCount })}</span>
              )}
              {errorCount > 0 && (
                <span className="rounded-full bg-[#fdebef] px-3 py-1 text-[#c23a5b]">{t("{errorCount} with problems", { errorCount })}</span>
              )}
            </div>
          </div>

          {result.fatalError ? (
            <div className="flex items-center gap-2 rounded-2xl bg-[#fdebef] p-3 text-sm text-[#c23a5b]">
              <XCircleIcon className="size-4 shrink-0" />
              {result.fatalError}
            </div>
          ) : (
            <>
              {errorCount > 0 && (
                <p className="text-xs text-muted-foreground">Rows with problems are skipped. Fix them and upload again.</p>
              )}
              <div className="max-h-[460px] overflow-auto rounded-2xl bg-muted/30">
                <Table>
                  <TableHeader className="sticky top-0">
                    <TableRow>
                      <TableHead className="w-10">#</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Unit</TableHead>
                      <TableHead className="text-right">How many</TableHead>
                      <TableHead>Location</TableHead>
                      <TableHead className="text-right">Warn below</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.rows.map((row) => (
                      <RowView key={row.rowNumber} row={row} />
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </section>
      )}

      {/* Actions */}
      {result && !result.fatalError && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={reset} disabled={submitting}>
            Clear
          </Button>
          <Button onClick={handleImport} disabled={submitting || validRows.length === 0}>
            {submitting ? <Loader2Icon className="animate-spin" /> : <UploadIcon />}
            {tn(validRows.length, "Add all {n} item", "Add all {n} items")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The columns a file may have, in plain words. */
const COLUMNS = [
  { key: "name", label: "item name", must: true },
  { key: "unit", label: "buying unit" },
  { key: "base_unit", label: "small unit" },
  { key: "pieces_per_unit", label: "small units in one" },
  { key: "min_quantity", label: "warn below" },
  { key: "quantity", label: "starting amount" },
  { key: "location", label: "location (else the main one)" },
  { key: "notes", label: "notes" },
];

function StepTitle({ n, tone, title }: { n: number; tone: Tone; title: string }) {
  return (
    <h2 className="flex items-center gap-3 text-base font-semibold text-foreground">
      <span className={cn("grid size-8 place-items-center rounded-full text-sm text-white", tone.bold)}>{n}</span>
      {title}
    </h2>
  );
}

function RowView({ row }: { row: ParsedInventoryRow }) {
  const hasError = row.errors.length > 0;
  const hasWarning = row.warnings.length > 0;
  return (
    <TableRow className={hasError ? "bg-destructive/5" : undefined}>
      <TableCell className="text-muted-foreground">
        {row.rowNumber}
      </TableCell>
      <TableCell className="font-medium">{row.name || "—"}</TableCell>
      <TableCell className="text-muted-foreground">
        {row.unit}
        {row.base_unit && row.base_unit !== row.unit ? ` → ${row.base_unit}` : ""}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {row.quantity ?? "—"}
      </TableCell>
      <TableCell className="text-muted-foreground">
        {row.location || (row.quantity !== null ? "Main location" : "—")}
      </TableCell>
      <TableCell className="text-right tabular-nums">{row.min_quantity}</TableCell>
      <TableCell>
        {hasError ? (
          <span className="text-destructive flex items-center gap-1 text-xs">
            <XCircleIcon className="size-3.5" />
            {row.errors.join("; ")}
          </span>
        ) : hasWarning ? (
          <span className="flex items-center gap-1 text-xs text-warning">
            <AlertTriangleIcon className="size-3.5" />
            {row.warnings.join("; ")}
          </span>
        ) : (
          <span className="flex items-center gap-1 text-xs text-success">
            <CheckCircle2Icon className="size-3.5" />
            Ready
          </span>
        )}
      </TableCell>
    </TableRow>
  );
}
