import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowDown, Check, CheckCircle2, Copy } from "lucide-react";
import { when } from "@/components/BackupSettings";
import * as api from "@/lib/api/mindvault";

const FEW = 5;

const SEEN = "mindvault:problems-seen";
const SECTION = "recent-problems";

/** How many problems this admin has not seen yet, for the number next to Settings. */
export function useNewProblems(admin: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!admin) return setCount(0);
    let stopped = false;
    // An error here says nothing: the server may be restarting, and the page says so itself.
    const load = () => api.getProblems().then((l) => !stopped && setCount(l.new), () => {});
    void load();
    const timer = window.setInterval(load, 60_000);
    window.addEventListener(SEEN, load);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener(SEEN, load);
    };
  }, [admin]);
  return count;
}

interface Problems {
  log: api.ProblemLog | null;
  failed: string | null;
  /** What was new when the page was opened, or came in since. It stays marked until you leave. */
  isNew: (p: api.Problem) => boolean;
}

export function useProblemLog(): Problems {
  const [log, setLog] = useState<api.ProblemLog | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const seenBefore = useRef<string | null>(null);

  useEffect(() => {
    let stopped = false;
    const load = () =>
      api
        .getProblems()
        .then((l) => {
          if (stopped) return;
          seenBefore.current ??= l.seen;
          setLog(l);
          setFailed(null);
        })
        .catch((e) => !stopped && setFailed(e instanceof Error ? e.message : String(e)));
    void load();
    const timer = window.setInterval(load, 30_000);
    window.addEventListener(SEEN, load);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener(SEEN, load);
    };
  }, []);

  return { log, failed, isNew: (p) => p.at > (seenBefore.current ?? "") };
}

/** At the top of Settings, because the list itself is at the bottom. It stays until you leave:
 *  if it went while the page scrolls to the list, the list would jump. */
export function ProblemsNotice({ problems: { log, isNew } }: { problems: Problems }) {
  const count = Math.max(log?.new ?? 0, log?.entries.filter(isNew).length ?? 0);
  if (!count) return null;
  return (
    <div role="status" className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3">
      <p className="flex items-center gap-2 text-sm font-medium">
        <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
        {count === 1 ? "1 new problem" : `${count} new problems`} since you last looked
      </p>
      <button
        type="button"
        onClick={() => document.getElementById(SECTION)?.scrollIntoView({ behavior: "smooth", block: "start" })}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-[11px] font-medium transition hover:border-primary/40 hover:text-primary"
      >
        <ArrowDown className="h-3 w-3" /> Show
      </button>
    </div>
  );
}

/** The problem log, for admins: what failed, when and why. Nothing here needs saving. */
export function RecentProblems({ problems: { log, failed: loadFailed, isNew } }: { problems: Problems }) {
  const [copyFailed, setCopyFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  const entries = log?.entries ?? [];
  // Whatever is new is shown, so that nothing counts as seen behind "Show all".
  const few = Math.max(FEW, entries.filter(isNew).length);
  const shown = all ? entries : entries.slice(0, few);

  // Seen means that the list was on the screen, not that Settings was open.
  const hasList = entries.length > 0;
  useEffect(() => {
    if (!hasList || !listRef.current) return;
    const watch = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { rootMargin: "-10% 0px" });
    watch.observe(listRef.current);
    return () => watch.disconnect();
  }, [hasList]);
  useEffect(() => {
    if (!onScreen || !log?.new || document.visibilityState !== "visible") return;
    api.markProblemsSeen(log.entries[0].at).then(
      () => window.dispatchEvent(new Event(SEEN)),
      () => {},
    );
  }, [onScreen, log]);

  const copy = async () => {
    const text = entries
      .map((p) => `${p.at}  ${p.area}${p.count > 1 ? `  (${p.count} times since ${p.first})` : ""}\n  ${p.message}${p.detail ? `\n  ${p.detail}` : ""}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setCopyFailed(false);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyFailed(true);
    }
  };

  return (
    <section id={SECTION} className="mt-10 scroll-mt-6 rounded-2xl border border-border bg-card p-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Recent problems</h2>
        {entries.length > 0 && (
          <button
            type="button"
            onClick={copy}
            title="Copy the list, for whoever helps you with MindVault"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy list"}
          </button>
        )}
      </div>

      {(loadFailed || copyFailed) && (
        <p role="alert" className="mt-3 break-words text-xs text-destructive">
          {loadFailed ? `Couldn't load the problems: ${loadFailed}` : "The list could not be copied."}
        </p>
      )}
      {log && entries.length === 0 && (
        <p className="mt-4 flex items-center gap-2 text-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" /> No problems in the last {log.days} days
        </p>
      )}
      {entries.length > 0 && (
        <ul ref={listRef} className="mt-2 divide-y divide-border">
          {shown.map((p) => (
            <li key={`${p.area}|${p.message}|${p.detail}`} className="flex gap-3 py-3.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-caution-foreground" />
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm leading-relaxed">
                  {isNew(p) && (
                    <span className="mr-1.5 rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-medium text-destructive-foreground">New</span>
                  )}
                  {p.message}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {p.area} · {when(p.at)}
                  {p.count > 1 && ` · ${p.count} times since ${when(p.first)}`}
                </p>
                {p.detail && <p className="mt-1 break-words font-mono text-[11px] text-muted-foreground">{p.detail}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {entries.length > few && (
        <button type="button" onClick={() => setAll((v) => !v)} className="text-xs font-medium text-primary hover:underline">
          {all ? "Show fewer" : `Show all ${entries.length}`}
        </button>
      )}
      <p className="mt-4 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
        File names can appear here. Questions, answers, document text and API keys are never written down. Entries are removed after{" "}
        {log?.days ?? 90} days, or sooner if there are very many.
      </p>
    </section>
  );
}
