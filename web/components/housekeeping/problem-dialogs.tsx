"use client";

import { t } from "@/lib/i18n";
import { useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { Loader2, SendIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PhotoPicker, type Picked } from "@/components/housekeeping/photo";
import { roleLabel } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { Housekeeping, type CleaningPerson, type CleaningProblem } from "@/lib/resources";
import { cn } from "@/lib/utils";

// The one form for every step of a cleaning problem: send a new one, give it
// to someone else, say it is clean, or say it is still not clean. Only the
// boxes a step needs are shown.

export type StepAction =
  | { kind: "send" }
  | { kind: "pass" | "cleaned" | "not_clean"; problem: CleaningProblem };

const TEXT = {
  send: {
    title: "Something is not clean",
    hint: "Take a photo, write the place, and choose who to send it to.",
    note: "What is wrong",
    example: "Example: The floor is wet and dirty",
    button: "Send",
    saved: "Sent",
  },
  pass: {
    title: "Give it to someone else",
    hint: "They get it on their phone right away.",
    note: "Message",
    example: "Example: Please do this first",
    button: "Send",
    saved: "Sent",
  },
  cleaned: {
    title: "It is clean now",
    hint: "You can add a photo to show it. You can also send without one.",
    note: "Message",
    example: "Example: Cleaned and dry",
    button: "Send: it is clean",
    saved: "Sent. Well done!",
  },
  not_clean: {
    title: "Still not clean",
    hint: "It goes back to the same person.",
    note: "What is still wrong",
    example: "Example: Look behind the door",
    button: "Send back",
    saved: "Sent back",
  },
} as const;

/** Housekeepers first: most problems go to them. */
const ROLE_ORDER = ["housekeeping", "supervisor", "admin", "owner"];

function PersonPicker({
  people,
  value,
  onChange,
}: {
  people: CleaningPerson[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (people.length === 0) {
    return (
      <p className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">
        There is no one to send to yet. Add a supervisor or a housekeeper on the Staff page first.
      </p>
    );
  }
  return (
    <div className="space-y-3" role="radiogroup" aria-label="Send to">
      {ROLE_ORDER.map((role) => {
        const group = people.filter((p) => p.role === role);
        if (!group.length) return null;
        return (
          <div key={role} className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">{roleLabel(role)}</p>
            <div className="flex flex-wrap gap-2">
              {group.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={value === p.id}
                  onClick={() => onChange(p.id)}
                  data-no-translate
                  className={cn(
                    "min-h-10 rounded-full px-4 py-2 text-sm font-semibold transition outline-none focus-visible:ring-4 focus-visible:ring-ring",
                    value === p.id ? "bg-primary text-primary-foreground" : "bg-muted text-foreground hover:bg-muted/70",
                  )}>
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const Label = ({ htmlFor, optional, children }: { htmlFor?: string; optional?: boolean; children: React.ReactNode }) => (
  <label htmlFor={htmlFor} className="text-sm font-medium">
    {children} {optional && <span className="font-normal text-muted-foreground">(you can skip this)</span>}
  </label>
);

export function StepDialog({
  action,
  people,
  places,
  onClose,
  onSaved,
}: {
  action: StepAction;
  people: CleaningPerson[];
  /** Places already used, offered as one-tap choices. */
  places: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { kind } = action;
  const text = TEXT[kind];
  const [photo, setPhoto] = useState<Picked | null>(null);
  // The photo's id once uploaded, so trying again doesn't send it twice.
  const [uploaded, setUploaded] = useState<{ blob: Blob; id: string } | null>(null);
  const [place, setPlace] = useState("");
  const [note, setNote] = useState("");
  const choices = kind === "pass" ? people.filter((p) => p.id !== action.problem.sent_to_id) : people;
  const [to, setTo] = useState(choices.length === 1 ? choices[0].id : "");
  const [saving, setSaving] = useState(false);
  const needsPerson = kind === "send" || kind === "pass";

  async function save() {
    if (saving) return;
    if (kind === "send" && !photo && !note.trim()) return toast.error("Take a photo or write what is wrong.");
    if (kind === "send" && !place.trim()) return toast.error("Write the place.");
    if (needsPerson && !to) return toast.error("Choose who to send it to.");
    setSaving(true);
    try {
      let photoId: string | undefined;
      if (photo) {
        photoId = uploaded?.blob === photo.blob ? uploaded.id : await Housekeeping.putPhoto(photo.blob);
        setUploaded({ blob: photo.blob, id: photoId });
      }
      const step = { note: note.trim() || undefined, photo_id: photoId };
      if (action.kind === "send") await Housekeeping.sendProblem({ ...step, place: place.trim(), to });
      else if (action.kind === "pass") await Housekeeping.passProblem(action.problem.id, { ...step, to });
      else if (action.kind === "cleaned") await Housekeeping.problemCleaned(action.problem.id, step);
      else await Housekeeping.problemNotClean(action.problem.id, step);
      toast.success(text.saved);
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't send. Please try again."));
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{text.title}</DialogTitle>
          <DialogDescription>{text.hint}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {action.kind !== "send" && (
            <p className="rounded-2xl bg-primary/[0.06] px-4 py-3 font-semibold" data-no-translate>
              {action.problem.place}
            </p>
          )}
          {kind !== "pass" && (
            <div className="space-y-1.5">
              <Label optional={kind !== "send"}>Photo</Label>
              <PhotoPicker photo={photo} onChange={setPhoto} disabled={saving} />
            </div>
          )}

          {kind === "send" && (
            <div className="space-y-1.5">
              <Label htmlFor="hk-problem-place">Place</Label>
              <Input
                id="hk-problem-place"
                maxLength={80}
                autoComplete="off"
                value={place}
                onChange={(e) => setPlace(e.target.value)}
                placeholder="Example: Toilet 2, first floor"
              />
              {places.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1" data-no-translate>
                  {places.slice(0, 10).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPlace(p)}
                      className={cn(
                        "rounded-full px-3 py-1.5 text-sm font-medium transition outline-none focus-visible:ring-4 focus-visible:ring-ring",
                        place.trim().toLowerCase() === p.toLowerCase()
                          ? "bg-highlight text-highlight-foreground"
                          : "bg-muted hover:bg-muted/70",
                      )}>
                      {p}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {needsPerson && (
            <div className="space-y-2">
              <Label>Send to</Label>
              <PersonPicker people={choices} value={to} onChange={setTo} />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="hk-problem-note" optional>
              {text.note}
            </Label>
            <Textarea
              id="hk-problem-note"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={text.example}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button size="lg" onClick={save} disabled={saving || (needsPerson && choices.length === 0)}>
            {saving ? <Loader2 className="animate-spin" /> : <SendIcon />}
            {text.button}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Sent by mistake? */
export function TakeBackDialog({ problem, onClose, onSaved }: { problem: CleaningProblem; onClose: () => void; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);
  async function remove() {
    setSaving(true);
    try {
      await Housekeeping.removeProblem(problem.id);
      toast.success("Taken back");
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't take it back. Please try again."));
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Take back “{place}”?", { place: problem.place })}</DialogTitle>
          <DialogDescription>It leaves everyone&apos;s list.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={remove} disabled={saving}>
            {saving && <Loader2 className="animate-spin" />}
            Take back
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
