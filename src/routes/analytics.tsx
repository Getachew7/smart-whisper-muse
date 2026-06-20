import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ShieldCheck, MessageSquare, AlertTriangle, Database, FileText } from "lucide-react";
import { useMindvault } from "@/context/MindvaultContext";
import * as api from "@/lib/api/mindvault";
import type { AnalyticsData } from "@/lib/api/mindvault";

export const Route = createFileRoute("/analytics")({
  head: () => ({
    meta: [
      { title: "Analytics — MINDVAULT" },
      { name: "description", content: "Trust and usage analytics for your private knowledge OS — grounding, citations, and coverage." },
      { property: "og:title", content: "Analytics — MINDVAULT" },
      { property: "og:description", content: "How grounded your answers are, what they cite, and what's never touched." },
    ],
  }),
  component: AnalyticsPage,
});

const pct = (x: number) => `${Math.round(x * 100)}%`;

function TrustCard({
  icon: Icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: any;
  label: string;
  value: string;
  sub: string;
  accent?: "ok" | "warn";
}) {
  const valColor =
    accent === "warn"
      ? "text-amber-600 dark:text-amber-500"
      : accent === "ok"
        ? "text-emerald-600 dark:text-emerald-400"
        : "";
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl border border-border bg-card p-5"
    >
      <div className="flex items-center justify-between">
        <div className="h-9 w-9 rounded-lg bg-surface border border-border flex items-center justify-center">
          <Icon className="h-4 w-4 text-primary" />
        </div>
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      </div>
      <div className={`mt-4 text-3xl font-semibold tabular-nums ${valColor}`}>{value}</div>
      <div className="text-xs text-muted-foreground mt-1">{sub}</div>
    </motion.div>
  );
}

/** Hand-rolled bar chart — no chart lib, so it's SSR-safe and dependency-light. */
function TrendBars({ data }: { data: { date: string; count: number }[] }) {
  const max = Math.max(...data.map((d) => d.count), 1);
  return (
    <div className="flex items-end gap-1 h-28">
      {data.map((d) => (
        <div
          key={d.date}
          className="flex-1 flex flex-col justify-end"
          title={`${d.date}: ${d.count} answer${d.count === 1 ? "" : "s"}`}
        >
          <div
            className="w-full rounded-t-sm bg-primary/70 hover:bg-primary transition-colors"
            style={{ height: `${(d.count / max) * 100}%`, minHeight: d.count ? "4px" : "1px" }}
          />
        </div>
      ))}
    </div>
  );
}

function AnalyticsPage() {
  const { activeWorkspace } = useMindvault();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    api
      .getAnalytics(activeWorkspace.id)
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setErr(e?.message ?? String(e));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace.id]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-8 py-10">
        <h1 className="font-serif text-3xl font-medium tracking-tight">Analytics</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          How grounded your answers are, which documents they lean on, and what's never been touched.
          Computed locally from your own history — nothing telemetered.
        </p>

        {loading && <div className="mt-10 text-sm text-muted-foreground">Crunching your workspace…</div>}

        {err && !loading && (
          <div className="mt-10 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            Couldn't load analytics: {err}
          </div>
        )}

        {data && !loading && data.totalAnswers === 0 && (
          <div className="mt-10 rounded-2xl border border-border bg-card p-8 text-center">
            <p className="text-sm text-muted-foreground">
              No answers in this workspace yet. Ask a few questions and your grounding and citation
              stats will show up here.
            </p>
          </div>
        )}

        {data && !loading && data.totalAnswers > 0 && (
          <>
            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <TrustCard
                icon={ShieldCheck}
                label="Grounding"
                value={pct(data.groundingRate)}
                sub={`${data.groundedAnswers} of ${data.totalAnswers} answers cited a source`}
                accent="ok"
              />
              <TrustCard
                icon={MessageSquare}
                label="Answers"
                value={String(data.totalAnswers)}
                sub="across this workspace"
              />
              <TrustCard
                icon={AlertTriangle}
                label="Unbacked"
                value={String(data.unbackedAnswers)}
                sub="no source cited — includes clarifying Qs & refusals"
                accent={data.unbackedAnswers > 0 ? "warn" : undefined}
              />
              <TrustCard
                icon={Database}
                label="Documents"
                value={String(data.documentCount)}
                sub="indexed in this vault"
              />
            </div>

            <div className="mt-6 rounded-2xl border border-border bg-card p-6">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Answer volume</h3>
                <span className="text-[11px] text-muted-foreground">last 14 days</span>
              </div>
              <div className="mt-4">
                <TrendBars data={data.answersPerDay} />
              </div>
            </div>

            <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-border bg-card p-6">
                <h3 className="text-sm font-semibold">Most-cited documents</h3>
                <p className="text-[11px] text-muted-foreground mt-0.5">What your answers actually rely on.</p>
                <div className="mt-4 space-y-2.5">
                  {data.topCited.length === 0 && (
                    <div className="text-xs text-muted-foreground">No citations yet.</div>
                  )}
                  {data.topCited.map((d) => {
                    const max = data.topCited[0]?.answers || 1;
                    return (
                      <div key={d.documentId}>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-sm flex items-center gap-2 min-w-0">
                            <FileText className="h-3.5 w-3.5 text-primary shrink-0" />
                            <span className="truncate">{d.filename}</span>
                          </span>
                          <span className="text-[11px] tabular-nums text-muted-foreground shrink-0">
                            {d.answers} answer{d.answers === 1 ? "" : "s"}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-surface overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary/70"
                            style={{ width: `${(d.answers / max) * 100}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-6">
                <h3 className="text-sm font-semibold">Coverage gaps</h3>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Indexed documents no answer has ever cited.
                </p>
                <div className="mt-4 space-y-2">
                  {data.neverCited.length === 0 && (
                    <div className="text-xs text-emerald-600 dark:text-emerald-400">
                      Every document has been cited at least once.
                    </div>
                  )}
                  {data.neverCited.slice(0, 12).map((d) => (
                    <div key={d.documentId} className="flex items-center gap-2 text-sm">
                      <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <span className="truncate text-muted-foreground">{d.filename}</span>
                    </div>
                  ))}
                  {data.neverCited.length > 12 && (
                    <div className="text-[11px] text-muted-foreground">
                      +{data.neverCited.length - 12} more
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
