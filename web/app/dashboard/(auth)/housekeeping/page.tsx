"use client";

import { t } from "@/lib/i18n";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "@/lib/i18n/toast";

import {
  BroomIcon,
  CheckCircle2Icon,
  CheckIcon,
  Loader2,
  PencilIcon,
  PlusIcon,
  SparklesIcon,
  TriangleAlertIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { Segmented } from "@/components/segmented";
import { StoreStat } from "@/components/store/store-cards";
import { tones } from "@/components/layout/sidebar/nav-data";
import {
  JobCard,
  JobDialog,
  ProgressCard,
  RemoveJobDialog,
  dayLabel,
  longDay,
  timeOf,
  type HistoryData,
  type Job,
  type TodayData,
} from "@/components/housekeeping/housekeeping-ui";
import { ProblemsView } from "@/components/housekeeping/problems";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { usesCleaningProblems } from "@/lib/shared/role-rules";
import { Housekeeping } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

// Housekeeping: the cafe cleaning list. Staff tap Done when a job is
// finished; the owner, managers and supervisors change the list and see the
// history. The owner, managers, supervisors and housekeepers also send each
// other places that are not clean, with a photo (components/housekeeping/problems).

type View = "problems" | "today" | "history";
type Range = "7" | "30";

/** How often the list reloads by itself, so phones show what others did. */
const REFRESH_MS = 60_000;

export default function HousekeepingPage() {
  return (
    <Suspense fallback={null}>
      <HousekeepingScreen />
    </Suspense>
  );
}

function HousekeepingScreen() {
  // An alert opens the page on its own problem (?problem=…).
  const wanted = useSearchParams().get("problem");
  const [canSend] = useState(() => usesCleaningProblems(getUser()?.role) && can("housekeeping", "write"));
  const [view, setView] = useState<View>(canSend ? "problems" : "today");
  const [openedFor, setOpenedFor] = useState(wanted);
  if (openedFor !== wanted) {
    // Another alert was tapped while the page was open.
    setOpenedFor(wanted);
    if (wanted && canSend) setView("problems");
  }
  const [data, setData] = useState<TodayData | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  // Which job is being saved right now (its button shows a spinner).
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ job: Job | null } | null>(null);
  const [removing, setRemoving] = useState<Job | null>(null);
  const [addingStarter, setAddingStarter] = useState(false);

  const load = useCallback(async (quiet = false) => {
    try {
      const d: TodayData = await Housekeeping.today();
      setData(d);
      setFailed(false);
    } catch (e) {
      if (!quiet) toast.error(friendlyError(e, "Couldn't load the cleaning list. Please try again."));
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
    // Keep the list fresh while the page is open, and when it comes back to the front.
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load(true);
    }, REFRESH_MS);
    const onFocus = () => load(true);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const canManage = !!data?.can_manage;
  const jobs = useMemo(() => data?.jobs ?? [], [data]);
  const dayJobs = jobs.filter((j) => j.how_often === "day");
  const weekJobs = jobs.filter((j) => j.how_often === "week");
  const places = useMemo(
    () => [...new Set(jobs.map((j) => j.place).filter((p): p is string => !!p))].sort(),
    [jobs],
  );

  async function markDone(job: Job) {
    setBusyId(job.id);
    try {
      await Housekeeping.done(job.id);
      toast.success(`Done: ${job.name}`);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setBusyId(null);
      load(true);
    }
  }

  async function undo(job: Job) {
    if (!job.done) return;
    setBusyId(job.id);
    try {
      await Housekeeping.undo(job.done.id);
      toast.success("Taken back");
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't take it back. Please try again."));
    } finally {
      setBusyId(null);
      load(true);
    }
  }

  async function move(job: Job, direction: "up" | "down") {
    setBusyId(job.id);
    try {
      await Housekeeping.moveJob(job.id, direction);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't move it. Please try again."));
    } finally {
      setBusyId(null);
      load(true);
    }
  }

  async function addStarter() {
    setAddingStarter(true);
    try {
      const { added } = await Housekeeping.addStarter();
      toast.success(added ? `${added} jobs added. Change them any time.` : "These jobs are already on the list.");
      await load(true);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't add the jobs. Please try again."));
    } finally {
      setAddingStarter(false);
    }
  }

  const section = (title: string, list: Job[], hint: string) =>
    list.length > 0 && (
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3 px-1">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{hint}</p>
        </div>
        {list.map((job) => {
          // Moving works inside the whole list, so use its place there.
          const at = jobs.indexOf(job);
          return (
            <JobCard
              key={job.id}
              job={job}
              editing={editing}
              busy={busyId === job.id}
              first={at === 0}
              last={at === jobs.length - 1}
              onDone={() => markDone(job)}
              onUndo={() => undo(job)}
              onEdit={() => setDialog({ job })}
              onRemove={() => setRemoving(job)}
              onMove={(d) => move(job, d)}
            />
          );
        })}
      </section>
    );

  return (
    <div className="mx-auto max-w-3xl space-y-6 pt-2">
      <PageHeader
        title="Housekeeping"
        description={
          view === "problems"
            ? "See something not clean? Take a photo and send it."
            : data
              ? `${longDay(data.today)} · Tap Done when a job is finished.`
              : "Tap Done when a job is finished."
        }
        action={
          canManage &&
          view === "today" &&
          jobs.length > 0 && (
            <>
              {editing && (
                <Button variant="outline" onClick={() => setDialog({ job: null })}>
                  <PlusIcon /> Add job
                </Button>
              )}
              <Button variant={editing ? "default" : "outline"} onClick={() => setEditing((e) => !e)}>
                {editing ? (
                  <>
                    <CheckIcon /> Finished
                  </>
                ) : (
                  <>
                    <PencilIcon /> Change list
                  </>
                )}
              </Button>
            </>
          )
        }
      />

      <Segmented<View>
        aria-label="Show"
        value={view}
        onChange={(v) => {
          setView(v);
          setEditing(false);
        }}
        options={[
          ...(canSend ? [{ value: "problems" as const, label: "Photos" }] : []),
          { value: "today", label: canSend ? "Today's jobs" : "Today" },
          { value: "history", label: "History" },
        ]}
      />

      {view === "problems" ? (
        <ProblemsView wanted={wanted} />
      ) : view === "history" ? (
        <HistoryView />
      ) : failed && !data ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-12 text-center shadow-soft">
          <p className="font-semibold">Couldn&apos;t load the cleaning list.</p>
          <Button variant="outline" onClick={() => load()}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <div className="space-y-3">
          <Skeleton className="h-28 rounded-card" />
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-card" />
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <EmptyList
          canManage={canManage}
          addingStarter={addingStarter}
          onStarter={addStarter}
          onAdd={() => setDialog({ job: null })}
        />
      ) : (
        <>
          {editing ? (
            <p className={cn("rounded-card p-4 text-sm", tones.sun.tile, tones.sun.ink)}>
              Change the list: add, change, move or remove jobs. Tap <strong>Finished</strong> when you are done.
            </p>
          ) : (
            <ProgressCard done={data.totals.done} total={data.totals.total} />
          )}
          {section(
            "Every day",
            dayJobs,
            editing ? `${dayJobs.length} jobs` : `${data.totals.day_done} of ${data.totals.day_total} done today`,
          )}
          {section(
            "Every week",
            weekJobs,
            editing ? `${weekJobs.length} jobs` : `${data.totals.week_done} of ${data.totals.week_total} done this week`,
          )}
          {editing && (
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <Button onClick={() => setDialog({ job: null })}>
                <PlusIcon /> Add job
              </Button>
              <Button variant="outline" onClick={addStarter} disabled={addingStarter}>
                {addingStarter ? <Loader2 className="animate-spin" /> : <SparklesIcon />}
                Add common jobs
              </Button>
            </div>
          )}
        </>
      )}

      {dialog && (
        <JobDialog
          key={dialog.job?.id ?? "new"}
          job={dialog.job}
          places={places}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            load(true);
          }}
        />
      )}
      {removing && (
        <RemoveJobDialog
          job={removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setRemoving(null);
            load(true);
          }}
        />
      )}
    </div>
  );
}

function EmptyList({
  canManage,
  addingStarter,
  onStarter,
  onAdd,
}: {
  canManage: boolean;
  addingStarter: boolean;
  onStarter: () => void;
  onAdd: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-14 text-center shadow-soft">
      <span className={cn("grid size-14 place-items-center rounded-full", tones.sea.tile, tones.sea.ink)}>
        <BroomIcon className="size-7" />
      </span>
      <p className="text-lg font-semibold">No cleaning jobs yet.</p>
      {canManage ? (
        <>
          <p className="max-w-sm text-sm text-muted-foreground">
            Start with a list of common jobs (tables, floor, toilets, kitchen, bins…) and change it to fit your cafe.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <Button onClick={onStarter} disabled={addingStarter}>
              {addingStarter ? <Loader2 className="animate-spin" /> : <SparklesIcon />}
              Add common jobs
            </Button>
            <Button variant="outline" onClick={onAdd}>
              <PlusIcon /> Add my own
            </Button>
          </div>
        </>
      ) : (
        <p className="max-w-sm text-sm text-muted-foreground">Ask your manager to add the cleaning jobs.</p>
      )}
    </div>
  );
}

// ── History ──────────────────────────────────────────────────────────────

function HistoryView() {
  const [range, setRange] = useState<Range>("7");
  // What was loaded, and for which choice (so switching shows the skeleton).
  const [loaded, setLoaded] = useState<{ range: Range; data: HistoryData } | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const data = loaded?.range === range ? loaded.data : null;

  useEffect(() => {
    let live = true;
    // The server counts back from its own today (branch time).
    Housekeeping.history(Number(range))
      .then((h: HistoryData) => {
        if (!live) return;
        setLoaded({ range, data: h });
        setFailed(false);
      })
      .catch((e) => {
        if (!live) return;
        toast.error(friendlyError(e, "Couldn't load the history. Please try again."));
        setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [range, reload]);

  // Days with nothing on the list and nothing done say nothing useful.
  const days = (data?.days ?? []).filter((d) => d.done.length > 0 || d.day_total > 0);

  return (
    <div className="space-y-5">
      <Segmented<Range>
        aria-label="How many days"
        value={range}
        onChange={setRange}
        options={[
          { value: "7", label: "Last 7 days" },
          { value: "30", label: "Last 30 days" },
        ]}
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StoreStat label="Jobs done" value={data ? data.totals.done : "…"} icon={CheckCircle2Icon} tone={tones.mint} />
        <StoreStat
          label="Every-day jobs missed"
          value={data ? data.totals.missed : "…"}
          icon={TriangleAlertIcon}
          tone={data && data.totals.missed > 0 ? tones.peach : tones.sea}
        />
      </div>

      {failed && !data ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-12 text-center shadow-soft">
          <p className="font-semibold">Couldn&apos;t load the history.</p>
          <Button variant="outline" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        [...Array(3)].map((_, i) => <Skeleton key={i} className="h-36 rounded-card" />)
      ) : days.length === 0 ? (
        <p className="rounded-card bg-card p-10 text-center text-muted-foreground shadow-soft">
          Nothing here yet. Jobs show here once someone taps Done.
        </p>
      ) : (
        days.map((d) => {
          const all = d.day_total > 0 && d.day_done >= d.day_total;
          return (
            <section key={d.day} className="space-y-3 rounded-card bg-card p-5 shadow-soft">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold">{dayLabel(d.day, data.today)}</h3>
                {d.day_total > 0 && (
                  <span
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-semibold",
                      all ? cn(tones.mint.tile, tones.mint.ink) : d.missed.length ? cn(tones.peach.tile, tones.peach.ink) : cn(tones.sea.tile, tones.sea.ink),
                    )}>{t("{day_done} of {day_total} every-day jobs done", { day_done: d.day_done, day_total: d.day_total })}</span>
                )}
              </div>

              {d.done.length > 0 && (
                <ul className="divide-y divide-border/60">
                  {d.done.map((line) => (
                    <li key={line.id} className="flex items-start gap-3 py-2.5 text-sm">
                      <span className="w-12 shrink-0 pt-px font-medium text-muted-foreground tabular-nums">{timeOf(line.at)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{line.name}</span>
                        {line.place && <span className="text-muted-foreground"> · {line.place}</span>}
                      </span>
                      <span className="shrink-0 text-muted-foreground">{line.by ?? "Till"}</span>
                    </li>
                  ))}
                </ul>
              )}

              {d.missed.length > 0 && (
                <div className={cn("rounded-2xl p-3 text-sm", tones.peach.tile)}>
                  <p className={cn("font-semibold", tones.peach.ink)}>Not done</p>
                  <p className="text-foreground/80">
                    {d.missed.map((m) => (m.place ? `${m.name} (${m.place})` : m.name)).join(", ")}
                  </p>
                </div>
              )}

              {d.done.length === 0 && d.missed.length === 0 && (
                <p className="text-sm text-muted-foreground">Nothing done yet today.</p>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
