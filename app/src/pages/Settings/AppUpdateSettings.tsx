import { t } from "@/i18n";
import { CheckCircle2, Download, DownloadCloud, RefreshCw, AlertTriangle, Shield, Globe, Sparkles } from "@/components/icons";
import { Button } from '@/components/ui/button';
import { useAppUpdater } from '@/hooks/useAppUpdater';
import { PLATFORM } from '@/lib/tenant-brand';

/** App updates, dressed in NYT Software Solutions' own colours and logo. */
export default function AppUpdateSettings() {
  const { status, currentVersion, update, percent, error, isDesktop, check, install } =
    useAppUpdater();

  const checking = status === 'checking';
  const busy = status === 'downloading' || status === 'ready';
  const hasUpdate = (status === 'available' || busy) && update;
  const width = `${percent ?? (status === 'ready' ? 100 : 10)}%`;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 p-4 md:p-8">
      {/* NYT banner */}
      <section
        className="relative overflow-hidden rounded-3xl p-6 text-white shadow-pop md:p-8"
        style={{ background: `linear-gradient(135deg, ${PLATFORM.navy} 0%, #0a3f86 55%, ${PLATFORM.blue} 100%)` }}
      >
        {/* soft light shapes */}
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full blur-3xl" style={{ background: `${PLATFORM.blue}55` }} />

        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="grid h-24 w-24 shrink-0 place-items-center rounded-2xl bg-white p-2.5 shadow-lg">
            <img src={PLATFORM.logo} alt={PLATFORM.company} draggable={false} className="h-full w-full select-none object-contain" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-white/70">App updates</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight md:text-3xl">{PLATFORM.product}</h1>
            <p className="mt-1 text-sm text-white/80">{t("by {company}", { company: PLATFORM.company })}</p>
          </div>
          <div className="rounded-2xl bg-white/12 px-4 py-3 text-left ring-1 ring-white/20 backdrop-blur sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/70">Your version</p>
            <p className="mt-0.5 font-mono text-2xl font-bold">{currentVersion || '—'}</p>
          </div>
        </div>
      </section>

      {/* Status */}
      <section className="rounded-3xl bg-card p-6 shadow-soft md:p-7">
        {hasUpdate ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white" style={{ background: PLATFORM.blue }}>
                <Sparkles className="h-5 w-5" />
              </span>
              <div>
                <p className="text-lg font-semibold text-foreground">{t("Version {version} is ready", { version: update!.version })}</p>
                <p className="text-sm text-muted-foreground">{t("A new version from {company}. You have {value}.", { company: PLATFORM.company, value: currentVersion || t('an older one') })}</p>
              </div>
            </div>

            {update!.notes && (
              <div className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-2xl bg-muted/50 p-4 text-sm text-muted-foreground">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: PLATFORM.navy }}>What's new</p>
                {update!.notes}
              </div>
            )}

            {busy ? (
              <div className="space-y-2">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{ width, background: `linear-gradient(90deg, ${PLATFORM.navy}, ${PLATFORM.blue})` }}
                  />
                </div>
                <p className="text-sm text-muted-foreground">
                  {status === 'ready'
                    ? 'Done. Starting again…'
                    : percent !== null
                      ? `Downloading… ${percent}%`
                      : 'Downloading…'}
                </p>
              </div>
            ) : (
              <Button size="lg" onClick={() => void install()} className="w-full sm:w-auto" style={{ background: PLATFORM.blue }}>
                <Download /> Install and start again
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full"
                style={{ background: `${PLATFORM.blue}1a`, color: status === 'uptodate' ? undefined : PLATFORM.blue }}
              >
                {status === 'uptodate' ? (
                  <CheckCircle2 className="h-5 w-5 text-success" />
                ) : status === 'error' ? (
                  <AlertTriangle className="h-5 w-5 text-destructive" />
                ) : (
                  <DownloadCloud className="h-5 w-5" />
                )}
              </span>
              <div>
                <p className="text-lg font-semibold text-foreground">
                  {status === 'uptodate'
                    ? "You're on the latest version"
                    : status === 'error'
                      ? "Couldn't check for updates"
                      : checking
                        ? 'Checking for updates…'
                        : 'Check for a new version'}
                </p>
                <p className="text-sm text-muted-foreground">
                  {!isDesktop
                    ? `Updates only work in the installed ${PLATFORM.product} app.`
                    : status === 'error' && error
                      ? error
                      : 'Updates are signed and sent to you by NYT Software Solutions.'}
                </p>
              </div>
            </div>
            <Button
              size="lg"
              onClick={() => void check(false)}
              disabled={!isDesktop || checking}
              className="shrink-0"
              style={{ background: PLATFORM.blue }}
            >
              <RefreshCw className={checking ? 'animate-spin' : ''} />
              {checking ? 'Checking…' : 'Check for updates'}
            </Button>
          </div>
        )}
      </section>

      {/* NYT footer */}
      <footer className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 pt-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Shield className="h-3.5 w-3.5" style={{ color: PLATFORM.blue }} />
          Built and kept up to date by <span className="font-semibold" style={{ color: PLATFORM.navy }}>{PLATFORM.company}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <Globe className="h-3.5 w-3.5" style={{ color: PLATFORM.blue }} />
          {PLATFORM.website}
        </span>
      </footer>
    </div>
  );
}
