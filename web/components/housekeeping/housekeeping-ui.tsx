"use client";

import { t } from "@/lib/i18n";
import { useState } from "react";
import { toast } from "@/lib/i18n/toast";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  Loader2,
  MapPinIcon,
  PencilIcon,
  Trash2Icon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Segmented } from "@/components/segmented";
import { tones } from "@/components/layout/sidebar/nav-data";
import { Housekeeping, type HowOften } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// Housekeeping: the cafe cleaning list. Shared bits for the page.

export type Job = {
  id: string;
  name: string;
  place: string | null;
  how_often: HowOften;
  done: { id: string; at: string; by: string | null; note: string | null; can_undo: boolean } | null;
};

export type TodayData = {
  today: string;
  week_start: string;
  can_manage: boolean;
  jobs: Job[];
  totals: { done: number; total: number; day_done: number; day_total: number; week_done: number; week_total: number };
};

export type HistoryDay = {
  day: string;
  done: { id: string; job_id: string; name: string; place: string | null; at: string; by: string | null; note: string | null }[];
  missed: { id: string; name: string; place: string | null }[];
  day_total: number;
  day_done: number;
};

export type HistoryData = {
  from: string;
  to: string;
  today: string;
  days: HistoryDay[];
  totals: { done: number; missed: number };
};

export const howOftenLabel: Record<HowOften, string> = { day: "Every day", week: "Every week" };

/** "9:40". */
export function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** A branch day ("YYYY-MM-DD") as words: "Today", "Yesterday", "Mon 7 Dec". */
export function dayLabel(day: string, today: string) {
  if (day === today) return "Today";
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const [ty, tm, td] = today.split("-").map(Number);
  const diff = Math.round((Date.UTC(ty, tm - 1, td) - date.getTime()) / 86_400_000);
  if (diff === 1) return "Yesterday";
  return date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** "Wednesday 9 December". */
export function longDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

// ── Progress ─────────────────────────────────────────────────────────────

export function ProgressCard({ done, total }: { done: number; total: number }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const all = total > 0 && done >= total;
  return (
    <div className={cn("space-y-3 rounded-card p-5 sm:p-6", all ? tones.mint.tile : tones.sea.tile)}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className={cn("text-sm font-medium", all ? tones.mint.ink : tones.sea.ink)}>
            {all ? "Everything is clean. Well done!" : "Done so far"}
          </p>
          <p className="text-3xl leading-tight font-semibold tabular-nums">
            {done} <span className="text-lg font-medium text-muted-foreground">{t("of {total} jobs", { total })}</span>
          </p>
        </div>
        <p className={cn("text-2xl font-semibold tabular-nums", all ? tones.mint.ink : tones.sea.ink)}>{pct}%</p>
      </div>
      <div
        className="h-3 overflow-hidden rounded-full bg-white/80"
        role="progressbar"
        aria-label="Jobs done"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}>
        <div
          className={cn("h-full rounded-full transition-[width] duration-500", all ? tones.mint.bold : tones.sea.bold)}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

// ── One job ──────────────────────────────────────────────────────────────

export function JobCard({
  job,
  editing,
  busy,
  first,
  last,
  onDone,
  onUndo,
  onEdit,
  onRemove,
  onMove,
}: {
  job: Job;
  editing: boolean;
  busy: boolean;
  first: boolean;
  last: boolean;
  onDone: () => void;
  onUndo: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onMove: (direction: "up" | "down") => void;
}) {
  const done = job.done;
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-card p-4 shadow-soft transition-colors sm:flex-row sm:items-center sm:gap-4 sm:p-5",
        done && !editing ? tones.mint.tile : "bg-card",
      )}>
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <span
          aria-hidden
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-full",
            done ? cn(tones.mint.bold, "text-white") : "bg-primary/[0.06] text-muted-foreground",
          )}>
          {done ? <CheckIcon className="size-6" strokeWidth={2.5} /> : <span className="size-4 rounded-full bg-white shadow-soft" />}
        </span>
        <div className="min-w-0 space-y-0.5">
          <p className="text-base font-semibold break-words">{job.name}</p>
          <p className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
            {job.place && (
              <span className="inline-flex items-center gap-1">
                <MapPinIcon className="size-3.5" />
                {job.place}
              </span>
            )}
            {job.how_often === "week" && <span>{t("{value}Once a week", { value: job.place ? "· " : "" })}</span>}
          </p>
          {done && !editing && (
            <p className={cn("text-sm font-medium", tones.mint.ink)}>
              {done.by ? t("Done by {name} at {time}", { name: done.by, time: timeOf(done.at) }) : t("Done at {time}", { time: timeOf(done.at) })}
              {job.how_often === "week" ? ` (${new Date(done.at).toLocaleDateString("en-GB", { weekday: "short" })})` : ""}
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-1.5">
        {editing ? (
          <>
            <Button variant="ghost" size="icon" onClick={() => onMove("up")} disabled={first || busy} aria-label={t("Move {name} up", { name: job.name })}>
              <ArrowUpIcon />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => onMove("down")} disabled={last || busy} aria-label={t("Move {name} down", { name: job.name })}>
              <ArrowDownIcon />
            </Button>
            <Button variant="outline" onClick={onEdit} disabled={busy}>
              <PencilIcon /> Change
            </Button>
            <Button variant="destructive" size="icon" onClick={onRemove} disabled={busy} aria-label={t("Remove {name}", { name: job.name })}>
              <Trash2Icon />
            </Button>
          </>
        ) : done ? (
          done.can_undo && (
            <Button variant="ghost" size="sm" onClick={onUndo} disabled={busy} title="Tapped Done by mistake? Take it back.">
              {busy && <Loader2 className="animate-spin" />}
              Undo
            </Button>
          )
        ) : (
          <Button size="lg" className="w-full sm:w-auto" onClick={onDone} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <CheckIcon strokeWidth={2.5} />}
            Done
          </Button>
        )}
      </div>
    </div>
  );
}

// ── Add or change a job ──────────────────────────────────────────────────

function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label} {hint && <span className="font-normal text-muted-foreground">({hint})</span>}
      </label>
      {children}
    </div>
  );
}

export function JobDialog({
  job,
  places,
  onClose,
  onSaved,
}: {
  /** The job to change, or null to add a new one. */
  job: Job | null;
  /** Places already used, offered as choices. */
  places: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(job?.name ?? "");
  const [place, setPlace] = useState(job?.place ?? "");
  const [howOften, setHowOften] = useState<HowOften>(job?.how_often ?? "day");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      const body = { name: name.trim(), place: place.trim(), how_often: howOften };
      if (job) await Housekeeping.updateJob(job.id, body);
      else await Housekeeping.addJob(body);
      toast.success(job ? "Saved" : "Job added");
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{job ? "Change job" : "Add a job"}</DialogTitle>
          <DialogDescription>Staff will see it on their list and tap Done when it is finished.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          <Field label="What to clean" htmlFor="hk-name">
            <Input
              id="hk-name"
              autoFocus
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Example: Clean the toilets"
            />
          </Field>
          <Field label="Where" hint="you can skip this" htmlFor="hk-place">
            <Input
              id="hk-place"
              maxLength={80}
              list="hk-places"
              value={place}
              onChange={(e) => setPlace(e.target.value)}
              placeholder="Example: Kitchen"
            />
            <datalist id="hk-places">
              {places.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </Field>
          <Field label="How often">
            <div>
              <Segmented<HowOften>
                aria-label="How often"
                value={howOften}
                onChange={setHowOften}
                options={[
                  { value: "day", label: "Every day" },
                  { value: "week", label: "Every week" },
                ]}
              />
            </div>
          </Field>
          <button type="submit" hidden />
        </form>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!name.trim() || saving}>
            {saving && <Loader2 className="animate-spin" />}
            {job ? "Save" : "Add job"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Take a job off the list ──────────────────────────────────────────────

export function RemoveJobDialog({ job, onClose, onRemoved }: { job: Job; onClose: () => void; onRemoved: () => void }) {
  const [saving, setSaving] = useState(false);
  async function remove() {
    setSaving(true);
    try {
      await Housekeeping.removeJob(job.id);
      toast.success("Job removed");
      onRemoved();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't remove it. Please try again."));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Remove “{name}”?", { name: job.name })}</DialogTitle>
          <DialogDescription>It leaves the list. Days it was done stay in the history.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={remove} disabled={saving}>
            {saving && <Loader2 className="animate-spin" />}
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
