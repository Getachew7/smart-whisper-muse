import { useEffect, useState } from "react";
import { AlertTriangle, DatabaseBackup, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import * as api from "@/lib/api/mindvault";

export interface BackupValues {
  enabled: boolean;
  time: string;
  keep: string;
  folder: string;
}

/** "today at 1:00 PM", "tomorrow at 1:00 PM", "Dec 24 at 1:00 PM" */
export function when(iso: string): string {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(d) - day(new Date())) / 86_400_000);
  const name =
    days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : d.toLocaleDateString([], { month: "short", day: "numeric" });
  return `${name} at ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

const mb = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`;

/** The backup part of Settings. The fields are saved with the page; the state is loaded here. */
export function BackupSettings({
  values,
  saved,
  onChange,
}: {
  values: BackupValues;
  /** What the server has now. "Back up now" uses that, not what is typed. */
  saved: BackupValues;
  onChange: (v: BackupValues) => void;
}) {
  const [status, setStatus] = useState<api.BackupStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (patch: Partial<BackupValues>) => onChange({ ...values, ...patch });
  const unsaved = JSON.stringify(values) !== JSON.stringify(saved);
  const running = !!status?.running;

  // Load the state, also after a save, and follow a backup while it is being made.
  useEffect(() => {
    let stopped = false;
    const load = () =>
      api
        .getBackupStatus()
        .then((s) => !stopped && setStatus(s))
        .catch((e) => !stopped && setProblem(e instanceof Error ? e.message : String(e)));
    void load();
    const timer = window.setInterval(load, running ? 1500 : 30_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [running, saved]);

  const backUpNow = async () => {
    setProblem(null);
    try {
      setStatus(await api.backUpNow());
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };

  const failed = problem || (status && !running && status.error ? `The last backup failed: ${status.error}` : "");

  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-6">
      <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Backup</h2>

      <Line title="Daily backup" desc="Accounts, conversations, documents and original files in one file, once a day">
        <button
          type="button"
          aria-pressed={values.enabled}
          aria-label="Daily backup"
          onClick={() => set({ enabled: !values.enabled })}
          className={`px-3 py-1.5 text-xs font-medium rounded-md border transition ${values.enabled ? "bg-primary text-primary-foreground border-transparent" : "border-border text-muted-foreground hover:text-foreground"}`}
        >
          {values.enabled ? "On" : "Off"}
        </button>
      </Line>
      {values.enabled && (
        <Line title="Time" desc="If MindVault is off then, the backup is made soon after it starts again">
          <Input
            type="time"
            aria-label="Backup time"
            value={values.time}
            onChange={(e) => set({ time: e.target.value })}
            className="w-32 bg-surface border-border text-sm"
          />
        </Line>
      )}
      <Line title="Backups to keep" desc="Older ones in the folder are deleted after each new backup">
        <Input
          type="number"
          min={1}
          max={365}
          aria-label="Backups to keep"
          value={values.keep}
          onChange={(e) => set({ keep: e.target.value })}
          className="w-32 bg-surface border-border text-sm"
        />
      </Line>
      <Line title="Folder" desc="On the computer that runs MindVault. Another disk or a USB drive also protects you if this one breaks. Empty = the usual folder.">
        <Input
          aria-label="Backup folder"
          value={values.folder}
          onChange={(e) => set({ folder: e.target.value })}
          placeholder="Usual folder"
          className="w-64 bg-surface border-border font-mono text-sm"
        />
      </Line>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 text-xs leading-relaxed" aria-live="polite">
          {failed && (
            <p className="mb-1 flex gap-1.5 text-destructive">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> <span className="min-w-0 break-words">{failed}</span>
            </p>
          )}
          {status && (
            <>
              <p>
                {running
                  ? "Making a backup…"
                  : status.last
                  ? `Last backup: ${when(status.last)}, ${mb(status.last_size)}`
                  : "No backup in this folder yet"}
                {!running && status.next && (new Date(status.next) <= new Date() ? ". Next: within a few minutes" : `. Next: ${when(status.next)}`)}
              </p>
              <p className="mt-0.5 break-all text-muted-foreground">
                {status.count > 0 && `${status.count} in `}
                {status.folder}
              </p>
              {!running && status.note && <p className="mt-1 break-words text-muted-foreground">{status.note}</p>}
            </>
          )}
        </div>
        <button
          type="button"
          onClick={backUpNow}
          disabled={running || unsaved}
          title={unsaved ? "Save your changes first" : undefined}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs hover:bg-muted disabled:opacity-50"
        >
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <DatabaseBackup className="h-3.5 w-3.5" />}
          {running ? "Backing up…" : "Back up now"}
        </button>
      </div>

      <p className="mt-4 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
        A backup is not encrypted: whoever has the file can read every document and conversation. API keys are not in it. Restoring is
        done on the computer that runs MindVault, with <span className="font-mono">backup.py restore</span>.
      </p>
    </section>
  );
}

function Line({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border py-4 sm:flex-nowrap">
      <div className="min-w-[10rem] flex-1">
        <div className="text-sm font-medium">{title}</div>
        <div className="mt-0.5 text-xs text-muted-foreground">{desc}</div>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
