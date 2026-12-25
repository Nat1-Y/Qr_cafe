"use client";

import { t, tr } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import {
  CameraIcon,
  CheckIcon,
  ChevronDownIcon,
  MapPinIcon,
  SparklesIcon,
  Undo2Icon,
  UsersIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/segmented";
import { tones } from "@/components/layout/sidebar/nav-data";
import { ProblemPhoto } from "@/components/housekeeping/photo";
import { StepDialog, TakeBackDialog, type StepAction } from "@/components/housekeeping/problem-dialogs";
import { friendlyError } from "@/lib/errors";
import { Housekeeping, type CleaningProblem, type CleaningProblems, type CleaningStep } from "@/lib/resources";
import { timeAgo } from "@/lib/staff/qr-live";
import { cn } from "@/lib/utils";

// Places that are not clean: take a photo, write the place, send it to one
// person. They clean it and send it back, with a photo if they want.

const REFRESH_MS = 20_000;
const PAGE = 10;
type Show = "open" | "clean";

export function ProblemsView({ wanted }: { wanted: string | null }) {
  const [data, setData] = useState<CleaningProblems | null>(null);
  const [failed, setFailed] = useState(false);
  const [show, setShow] = useState<Show>("open");
  const [limit, setLimit] = useState(PAGE);
  const [action, setAction] = useState<StepAction | null>(null);
  const [takingBack, setTakingBack] = useState<CleaningProblem | null>(null);
  // The problem an alert opened: shown once, then the person moves freely.
  const [marked, setMarked] = useState<string | null>(null);
  const shownFor = useRef<string | null>(null);

  const load = useCallback(async (quiet = false) => {
    try {
      const d = await Housekeeping.problems();
      setData(d);
      setFailed(false);
    } catch (e) {
      if (!quiet) toast.error(friendlyError(e, "Couldn't load the list. Please try again."));
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, REFRESH_MS);
    const onFocus = () => void load(true);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
    // A tapped alert (`wanted`) may be newer than the list: load it again.
  }, [load, wanted]);

  useEffect(() => {
    if (!wanted || !data || shownFor.current === wanted) return;
    const at = data.clean.findIndex((p) => p.id === wanted);
    if (at < 0 && !data.open.some((p) => p.id === wanted)) return;
    shownFor.current = wanted;
    /* eslint-disable react-hooks/set-state-in-effect */
    setShow(at < 0 ? "open" : "clean");
    if (at >= 0) setLimit((n) => Math.max(n, at + 1));
    setMarked(wanted);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [wanted, data]);

  useEffect(() => {
    if (marked) document.getElementById(`problem-${marked}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [marked]);

  const saved = () => {
    setAction(null);
    setTakingBack(null);
    void load(true);
  };

  // Mine first, then the others; the newest on top in both.
  const open = data ? [...data.open.filter((p) => p.for_me), ...data.open.filter((p) => !p.for_me)] : [];
  const list = show === "open" ? open : (data?.clean ?? []);

  return (
    <div className="space-y-5">
      <button
        type="button"
        disabled={!data}
        onClick={() => setAction({ kind: "send" })}
        className="flex w-full items-center gap-4 rounded-card bg-primary p-5 text-left text-primary-foreground shadow-glow transition outline-none hover:bg-primary-hover focus-visible:ring-4 focus-visible:ring-ring active:scale-[0.99] disabled:opacity-60 motion-reduce:active:scale-100">
        <span className="grid size-14 shrink-0 place-items-center rounded-full bg-white/20">
          <CameraIcon className="size-8" />
        </span>
        <span>
          <span className="block text-lg font-semibold">Something is not clean</span>
          <span className="block text-sm opacity-90">Tap here, take a photo and send it</span>
        </span>
      </button>

      {failed && !data ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-12 text-center shadow-soft">
          <p className="font-semibold">Couldn&apos;t load the list.</p>
          <Button variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        [...Array(2)].map((_, i) => <Skeleton key={i} className="h-56 rounded-card" />)
      ) : (
        <>
          <Segmented<Show>
            aria-label="Show"
            value={show}
            onChange={(v) => {
              setShow(v);
              setLimit(PAGE);
            }}
            options={[
              { value: "open", label: t("Not clean ({n})", { n: data.open.length }) },
              { value: "clean", label: "Cleaned" },
            ]}
          />
          {list.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-12 text-center shadow-soft">
              <span className={cn("grid size-14 place-items-center rounded-full", tones.mint.tile, tones.mint.ink)}>
                <SparklesIcon className="size-7" />
              </span>
              <p className="text-lg font-semibold">{show === "open" ? "Nothing to clean here." : "Nothing here yet."}</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                {show === "open"
                  ? "When someone sends you a place to clean, it shows here."
                  : "Places show here once they are cleaned."}
              </p>
            </div>
          ) : (
            <>
              {list.slice(0, limit).map((p) => (
                <ProblemCard
                  key={p.id}
                  problem={p}
                  marked={marked === p.id}
                  onAct={(kind) => setAction({ kind, problem: p })}
                  onTakeBack={() => setTakingBack(p)}
                />
              ))}
              {list.length > limit && (
                <div className="flex justify-center">
                  <Button variant="outline" onClick={() => setLimit((n) => n + PAGE)}>
                    Show more
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {action && data && (
        <StepDialog action={action} people={data.people} places={data.places} onClose={() => setAction(null)} onSaved={saved} />
      )}
      {takingBack && <TakeBackDialog problem={takingBack} onClose={() => setTakingBack(null)} onSaved={saved} />}
    </div>
  );
}

const someone = (name: string | null) => name ?? tr("Someone");

/** One step as a short line: "Hana → Almaz". */
function stepLine(s: CleaningStep) {
  const by = someone(s.by);
  const to = someone(s.to);
  if (s.kind === "cleaned") return t("{name} cleaned it", { name: by });
  if (s.kind === "not_clean") return t("{name} said: still not clean", { name: by });
  return t("{from} sent it to {to}", { from: by, to });
}

function ProblemCard({
  problem: p,
  marked,
  onAct,
  onTakeBack,
}: {
  problem: CleaningProblem;
  marked: boolean;
  onAct: (kind: "pass" | "cleaned" | "not_clean") => void;
  onTakeBack: () => void;
}) {
  const [all, setAll] = useState(false);
  const clean = p.status === "clean";
  const last = p.steps[p.steps.length - 1];
  // The newest picture of the dirt, and (once clean) the one that shows it clean.
  const dirty = p.steps.findLast((s) => s.kind !== "cleaned" && s.photo_id);
  const after = clean && last?.kind === "cleaned" && last.photo_id ? last : null;
  const problemNote = p.steps.findLast((s) => s.kind !== "cleaned" && s.note)?.note;
  const cleanNote = clean && last?.kind === "cleaned" ? last.note : null;

  return (
    <article
      id={`problem-${p.id}`}
      className={cn(
        "space-y-4 rounded-card p-4 shadow-soft sm:p-5",
        clean ? tones.mint.tile : "bg-card",
        marked && "ring-4 ring-ring",
      )}>
      {(dirty || after) && (
        <div className={cn("grid gap-3", dirty && after && "grid-cols-2")}>
          {dirty?.photo_id && (
            <ProblemPhoto id={dirty.photo_id} label={after ? "Before" : "Not clean"} className={after ? "h-44 w-full" : "h-56 w-full"} />
          )}
          {after?.photo_id && <ProblemPhoto id={after.photo_id} label={dirty ? "After" : "Clean"} className="h-44 w-full" />}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex min-w-0 items-center gap-1.5 text-lg font-semibold">
            <MapPinIcon className="size-5 shrink-0 text-primary" />
            <span className="min-w-0 break-words" data-no-translate>
              {p.place}
            </span>
          </h3>
          {clean ? (
            <span className={cn("inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-white", tones.mint.bold)}>
              <CheckIcon className="size-3.5" strokeWidth={2.5} /> Clean
            </span>
          ) : p.for_me ? (
            <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", tones.peach.tile, tones.peach.ink)}>For you</span>
          ) : null}
        </div>
        {problemNote && (
          <p className="text-base break-words whitespace-pre-wrap" data-no-translate>
            {problemNote}
          </p>
        )}
        {cleanNote && (
          <p className={cn("flex items-start gap-1.5 text-sm font-medium break-words", tones.mint.ink)}>
            <CheckIcon className="mt-0.5 size-4 shrink-0" />
            <span data-no-translate>{cleanNote}</span>
          </p>
        )}
        {last && (
          <p className="text-sm text-muted-foreground">
            <span data-no-translate>{stepLine(last)}</span> · {timeAgo(last.at)}
          </p>
        )}
      </div>

      {p.steps.length > 1 && (
        <div>
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full text-sm font-semibold text-primary outline-none focus-visible:ring-4 focus-visible:ring-ring">
            {all ? "Hide the steps" : "See all steps"}
            <ChevronDownIcon className={cn("size-4 transition-transform", all && "rotate-180")} />
          </button>
          {all && (
            <ol className="mt-3 space-y-3">
              {p.steps.map((s) => (
                <li key={s.id} className="flex gap-3 text-sm">
                  <span
                    aria-hidden
                    className={cn("mt-1.5 size-2 shrink-0 rounded-full", s.kind === "cleaned" ? tones.mint.dot : s.kind === "not_clean" ? tones.peach.dot : tones.sky.dot)}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-medium" data-no-translate>
                      {stepLine(s)}
                    </p>
                    {s.note && (
                      <p className="break-words text-foreground/80" data-no-translate>
                        {s.note}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">{timeAgo(s.at)}</p>
                  </div>
                  {s.photo_id && <ProblemPhoto id={s.photo_id} label={s.kind === "cleaned" ? "Clean" : "Not clean"} className="size-20 shrink-0 [&>span]:hidden" />}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {(p.can_clean || p.can_pass || p.can_remove || p.can_send_back) && (
        <div className="flex flex-wrap items-center gap-2">
          {p.can_clean && (
            <Button size="lg" className="w-full sm:w-auto" variant={p.for_me ? "default" : "outline"} onClick={() => onAct("cleaned")}>
              <CheckIcon strokeWidth={2.5} /> It is clean now
            </Button>
          )}
          {p.can_pass && (
            <Button variant={p.for_me ? "outline" : "ghost"} onClick={() => onAct("pass")}>
              <UsersIcon /> Give to someone else
            </Button>
          )}
          {p.can_send_back && (
            <Button variant="outline" onClick={() => onAct("not_clean")}>
              <Undo2Icon /> Still not clean
            </Button>
          )}
          {p.can_remove && (
            <Button variant="ghost" onClick={onTakeBack}>
              Take back
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
