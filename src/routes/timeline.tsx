import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { History, FileText, Search, X } from "lucide-react";
import { useMindvault } from "@/context/MindvaultContext";
import * as api from "@/lib/api/mindvault";
import type { TimelineData, TimelineEntry } from "@/lib/api/mindvault";
import { DocReader, OpenDoc } from "@/components/DocReader";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/timeline")({
  head: () => ({
    meta: [
      { title: "Timeline — MINDVAULT" },
      {
        name: "description",
        content: "Trace how any topic evolved across your meetings, in order.",
      },
      { property: "og:title", content: "Timeline — MINDVAULT" },
    ],
  }),
  component: TimelinePage,
});

const EXAMPLES = ["standup time", "pricing", "TikTok", "Fiverr"];

// kind → calm, meaning-signaling treatment (decision = clay, action = sage, fact = neutral)
function kindStyle(k: string): { badge: string; dot: string } {
  switch (k) {
    case "decision":
      return { badge: "bg-primary/10 text-primary", dot: "bg-primary" };
    case "action":
      return { badge: "bg-source/50 text-source-foreground", dot: "bg-source-foreground" };
    case "fact":
    default:
      return { badge: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" };
  }
}

function SourceChip({ filename, onOpen }: { filename: string; onOpen?: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`Open ${filename}`}
      className="inline-flex max-w-[18rem] items-center gap-1 rounded-md bg-source px-1.5 py-0.5 text-[11px] text-source-foreground transition-colors hover:bg-source-foreground/15"
    >
      <FileText className="h-3 w-3 shrink-0" />
      <span className="truncate">{filename}</span>
    </button>
  );
}

function TimelinePage() {
  const { activeWorkspace } = useMindvault();
  const [query, setQuery] = useState("");
  const [data, setData] = useState<TimelineData | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [openDoc, setOpenDoc] = useState<OpenDoc | null>(null);

  const q = query.trim();

  // debounced topic search
  useEffect(() => {
    if (!q || !activeWorkspace.id) {
      setData(null);
      setLoading(false);
      setErr(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErr(null);
    const t = setTimeout(() => {
      api
        .getTimeline(activeWorkspace.id, q)
        .then((d) => {
          if (!cancelled) {
            setData(d);
            setLoading(false);
          }
        })
        .catch((e) => {
          if (!cancelled) {
            setErr(e?.message ?? String(e));
            setData(null);
            setLoading(false);
          }
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, activeWorkspace.id]);

  const openSource = (e: TimelineEntry) =>
    setOpenDoc({
      documentId: e.source.documentId,
      filename: e.source.filename,
      targets: e.text ? [e.text] : [],
      about: e.text ? [e.text] : [],
      query: q || undefined,
    });

  const entries = data?.entries ?? [];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-8 py-10">
        <h1 className="flex items-center gap-2.5 font-serif text-3xl font-medium tracking-tight">
          <History className="h-7 w-7 text-primary" />
          Timeline
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Trace how a topic evolved across your meetings — in the order it actually unfolded.
        </p>

        <div className="relative mt-6">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
            placeholder="Trace a topic — e.g. pricing, TikTok, standup time"
            aria-label="Trace a topic"
            className="w-full rounded-xl border border-border bg-surface py-2.5 pl-10 pr-9 text-sm outline-none focus:ring-1 focus:ring-primary/40"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* empty / prompt state */}
        {!q && (
          <div className="mt-10 rounded-2xl border border-dashed border-border px-6 py-10 text-center">
            <History className="mx-auto h-8 w-8 text-muted-foreground/40" />
            <p className="mt-3 text-sm text-muted-foreground">
              Type a topic above to trace how it evolved across your meetings.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setQuery(ex)}
                  className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-foreground transition-colors hover:border-primary/40"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}

        {q && loading && (
          <div className="mt-8 text-sm text-muted-foreground">Tracing “{q}”…</div>
        )}

        {q && err && !loading && (
          <div className="mt-8 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            Couldn't trace that: {err}
          </div>
        )}

        {q && !loading && !err && data && (
          <>
            {entries.length === 0 ? (
              <div className="mt-8 rounded-2xl border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
                No meetings mention “{q}”.
              </div>
            ) : (
              <>
                <p className="mb-5 mt-8 text-[12px] text-muted-foreground">
                  {entries.length} meeting{entries.length === 1 ? "" : "s"} mention “{q}”, oldest
                  first.
                </p>
                <ol className="relative ml-2 border-l border-border">
                  {entries.map((e, i) => {
                    const ks = kindStyle(e.kind);
                    return (
                      <li key={i} className="relative pb-7 pl-6 last:pb-1">
                        <span
                          className={cn(
                            "absolute -left-[5px] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-background",
                            ks.dot,
                          )}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium tabular-nums text-foreground">
                            {e.date}
                          </span>
                          <span
                            className={cn(
                              "rounded-md px-1.5 py-0.5 text-[10px] uppercase tracking-wide",
                              ks.badge,
                            )}
                          >
                            {e.kind}
                          </span>
                        </div>
                        <p className="mt-1 text-sm leading-relaxed text-foreground">{e.text}</p>
                        <div className="mt-1.5">
                          <SourceChip filename={e.source.filename} onOpen={() => openSource(e)} />
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
          </>
        )}
      </div>

      <DocReader doc={openDoc} onClose={() => setOpenDoc(null)} />
    </div>
  );
}
