"use client";

import { t } from "@/lib/i18n";
import { useState } from "react";
import { toast } from "@/lib/i18n/toast";
import { AlertTriangleIcon, SendIcon, Trash2Icon, UsersIcon, UserIcon, ChefHatIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { friendlyError } from "@/lib/errors";
import { roleLabel } from "@/lib/auth";
import { Telegram, type AlertInfo, type Lang, type TelegramLink } from "@/lib/telegram";

function when(iso: string | null) {
  if (!iso) return null;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

/** One connected chat: who/what it is, its alerts, language, and test / remove. */
export function LinkCard({
  link,
  alerts,
  sections,
  onChange,
  onRemoved,
}: {
  link: TelegramLink;
  alerts: AlertInfo[];
  sections: Array<{ slug: string; name: string }>;
  onChange: (next: TelegramLink) => void;
  onRemoved: (id: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const editable = link.can_edit;
  // Owner-only alerts (approvals) show on the owner's own link (every branch).
  const shown = alerts.filter((a) => !a.owner_only || link.all_branches);

  const patch = async (key: string, body: Parameters<typeof Telegram.update>[1], ok?: string) => {
    setBusy(key);
    try {
      onChange(await Telegram.update(link.id, body));
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const r = await Telegram.test(link.id);
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't send the test message."));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("remove");
    try {
      await Telegram.remove(link.id);
      onRemoved(link.id);
      toast.success("Removed");
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't remove it. Please try again."));
      setBusy(null);
    }
  };

  const Icon = link.kind === "person" ? UserIcon : link.kind === "kitchen_group" ? ChefHatIcon : UsersIcon;
  const title =
    link.kind === "person"
      ? link.mine
        ? "You"
        : (link.person?.name ?? "Someone")
      : (link.chat_title ?? "Telegram group");
  const subtitle =
    link.kind === "person"
      ? [link.person?.role ? roleLabel(link.person.role) : null, link.chat_title ? `Telegram: ${link.chat_title}` : null, link.all_branches ? "Every branch" : null]
          .filter(Boolean)
          .join(" · ")
      : link.kind === "kitchen_group"
        ? "Kitchen or bar group"
        : "Staff group";

  const toggleSection = (slug: string) => {
    const next = link.sections.includes(slug) ? link.sections.filter((s) => s !== slug) : [...link.sections, slug];
    void patch(`section:${slug}`, { sections: next });
  };

  return (
    <div className="space-y-4 rounded-card bg-muted/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
              {title}
              {link.is_active ? <Badge variant="success">On</Badge> : <Badge variant="secondary">Off</Badge>}
            </p>
            {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
            {link.last_sent_at ? <p className="text-xs text-muted-foreground">{t("Last message: {when}", { when: when(link.last_sent_at) })}</p> : null}
          </div>
        </div>
        {editable ? (
          <div className="flex items-center gap-1 rounded-full bg-card p-1 shadow-soft" role="group" aria-label="Language">
            {(["en", "am"] as Lang[]).map((l) => (
              <Button
                key={l}
                size="xs"
                variant={link.language === l ? "selected" : "ghost"}
                disabled={busy != null}
                onClick={() => link.language !== l && void patch("lang", { language: l }, l === "am" ? "Messages in Amharic" : "Messages in English")}>
                {l === "en" ? "English" : "አማርኛ"}
              </Button>
            ))}
          </div>
        ) : null}
      </div>

      {link.last_error && !link.is_active ? (
        <p className="flex gap-2 rounded-xl bg-warning-soft px-3.5 py-3 text-sm text-warning">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
          {link.last_error}
        </p>
      ) : null}

      <ul className="divide-y divide-border rounded-xl bg-card px-4">
        {shown.map((a) => (
          <li key={a.id}>
            <label className="flex items-center justify-between gap-4 py-3">
              <span className="min-w-0">
                <span className="block font-medium text-foreground">{a.label}</span>
                <span className="block text-sm text-muted-foreground">{a.description}</span>
              </span>
              <Switch
                checked={!!link.alerts[a.id]}
                disabled={!editable || busy != null}
                onCheckedChange={(v) => void patch(`alert:${a.id}`, { alerts: { [a.id]: v } })}
                aria-label={a.label}
              />
            </label>
          </li>
        ))}
      </ul>

      {link.kind === "kitchen_group" ? (
        <div className="space-y-2">
          <p className="text-sm font-medium text-foreground">
            Sections this group makes{" "}
            <span className="font-normal text-muted-foreground">
              {link.sections.length ? "" : "(none picked: it gets everything)"}
            </span>
          </p>
          {sections.length ? (
            <div className="flex flex-wrap gap-2">
              {sections.map((s) => (
                <Button
                  key={s.slug}
                  size="sm"
                  variant={link.sections.includes(s.slug) ? "selected" : "outline"}
                  disabled={!editable || busy != null}
                  aria-pressed={link.sections.includes(s.slug)}
                  onClick={() => toggleSection(s.slug)}>
                  {s.name}
                </Button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Add menu sections (departments) first, under Menu.</p>
          )}
        </div>
      ) : null}

      {editable ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={busy != null || !link.is_active} onClick={() => void test()}>
            <SendIcon /> {busy === "test" ? "Sending…" : "Send a test message"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy != null}
            onClick={() => void patch("active", { is_active: !link.is_active }, link.is_active ? "Alerts paused" : "Alerts on")}>
            {link.is_active ? "Pause alerts" : "Turn alerts on"}
          </Button>
          {confirmRemove ? (
            <>
              <span className="text-sm text-muted-foreground">Remove this chat?</span>
              <Button size="sm" variant="destructive" disabled={busy != null} onClick={() => void remove()}>
                Yes, remove
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
                No
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" disabled={busy != null} onClick={() => setConfirmRemove(true)}>
              <Trash2Icon /> Remove
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}
