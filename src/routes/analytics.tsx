import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type ReactNode, type ElementType } from "react";
import { motion } from "framer-motion";
import {
  ShieldCheck,
  FileText,
  Database,
  MessageSquare,
  Layers,
  HardDrive,
  Flame,
  Target,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Boxes,
} from "lucide-react";
import { useMindvault } from "@/context/MindvaultContext";
import * as api from "@/lib/api/mindvault";
import type { AnalyticsData } from "@/lib/api/mindvault";
import { cn } from "@/lib/utils";
import { DocReader, type OpenDoc } from "@/components/DocReader";
import { useBackAgain } from "@/lib/connection";
import { fileSize } from "@/lib/file-size";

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

/* ------------------------------------------------------------------ helpers */

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const pct = (x: number) => `${Math.round(clamp01(x) * 100)}%`;
const fmtNum = (n: number) => n.toLocaleString();

function fmtDay(s: string): string {
  const d = new Date(`${s}T00:00:00`);
  return isNaN(d.getTime()) ? s : d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function relTime(ms: number): string {
  const diff = Date.now() - ms;
  const day = 86_400_000;
  if (diff < day) return "today";
  if (diff < 2 * day) return "yesterday";
  const d = Math.floor(diff / day);
  if (d < 30) return `${d}d ago`;
  const mo = Math.floor(d / 30);
  return mo < 12 ? `${mo}mo ago` : `${Math.floor(mo / 12)}y ago`;
}

// Earthy, theme-agnostic palette for file-kind segments — terracotta, olive,
// bronze, brick, khaki. All mid-tones, so they read on paper and on dark.
const KIND_COLORS: Record<string, string> = {
  pdf: "#c2531e",
  text: "#515e3e",
  audio: "#6e5a2f",
  video: "#a0503f",
  image: "#8a8466",
};
const KIND_LABEL: Record<string, string> = {
  pdf: "PDF",
  text: "Docs & text",
  audio: "Audio",
  video: "Video",
  image: "Images",
};

/** Trigger the SVG draw-in once mounted (keeps SSR output static, animates after). */
function useMounted(): boolean {
  const [m, setM] = useState(false);
  useEffect(() => {
    const r = requestAnimationFrame(() => setM(true));
    return () => cancelAnimationFrame(r);
  }, []);
  return m;
}

/** Opacity-only reveal — no transform, so text stays crisp (no GPU-layer blur). */
function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.45, delay, ease: "easeOut" }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-2xl border border-border bg-card", className)}>{children}</div>;
}

/* --------------------------------------------------------------- primitives */

/** A circular progress ring with centered content. Draws in on mount. */
function ProgressRing({
  value,
  size = 168,
  stroke = 13,
  color = "var(--source-foreground)",
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const mounted = useMounted();
  const offset = mounted ? c * (1 - clamp01(value)) : c;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} opacity={0.55} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 1.15s cubic-bezier(.22,1,.36,1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">{children}</div>
    </div>
  );
}

/** Multi-segment donut (file-kind composition). pathLength=100 → % units. */
function Donut({
  segments,
  size = 160,
  stroke = 20,
  children,
}: {
  segments: { color: string; value: number }[];
  size?: number;
  stroke?: number;
  children?: ReactNode;
}) {
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  const r = (size - stroke) / 2;
  const cx = size / 2;
  const mounted = useMounted();
  let acc = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} opacity={0.4} />
        {segments.map((s, i) => {
          const frac = s.value / total;
          const len = mounted ? frac * 100 : 0;
          const start = (acc / total) * 360 - 90;
          acc += s.value;
          return (
            <circle
              key={i}
              cx={cx}
              cy={cx}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={stroke}
              pathLength={100}
              strokeDasharray={`${len} ${100 - len}`}
              transform={`rotate(${start} ${cx} ${cx})`}
              style={{ transition: `stroke-dasharray .85s cubic-bezier(.22,1,.36,1) ${i * 0.07}s` }}
            />
          );
        })}
      </svg>
      {children && <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>}
    </div>
  );
}

/** Smooth area/line path from a series of values (Catmull-Rom → bezier). */
function smoothPath(values: number[], W: number, H: number, pad: number) {
  const n = values.length;
  const max = Math.max(...values, 1);
  const xs = (i: number) => (n === 1 ? W / 2 : pad + (i * (W - 2 * pad)) / (n - 1));
  const ys = (v: number) => H - pad - (v / max) * (H - 2 * pad);
  const pts = values.map((v, i) => [xs(i), ys(v)] as [number, number]);
  if (n === 1) {
    const y = pts[0][1];
    return {
      line: `M ${pad} ${y} L ${W - pad} ${y}`,
      area: `M ${pad} ${y} L ${W - pad} ${y} L ${W - pad} ${H - pad} L ${pad} ${H - pad} Z`,
      pts: [[W / 2, y]] as [number, number][],
    };
  }
  let line = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    line += ` C ${c1x} ${c1y} ${c2x} ${c2y} ${p2[0]} ${p2[1]}`;
  }
  const area = `${line} L ${pts[n - 1][0]} ${H - pad} L ${pts[0][0]} ${H - pad} Z`;
  return { line, area, pts };
}

/** Responsive area chart with gradient fill, draw-in, dots and hover columns. */
function AreaChart({
  values,
  labels,
  color = "var(--primary)",
  height = 168,
  formatValue = (v: number) => String(v),
}: {
  values: number[];
  labels: string[];
  color?: string;
  height?: number;
  formatValue?: (v: number) => string;
}) {
  const W = 720;
  const H = height;
  const pad = 16;
  const mounted = useMounted();
  const id = useRef(`g${Math.random().toString(36).slice(2)}`).current;
  const { line, area, pts } = useMemo(() => smoothPath(values, W, H, pad), [values, H]);
  const max = Math.max(...values, 1);
  const peakIdx = values.indexOf(Math.max(...values));
  const colW = (W - 2 * pad) / Math.max(values.length, 1);

  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" className="block">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.28} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      {/* faint baseline */}
      <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="var(--border)" strokeWidth={1} opacity={0.6} />
      <path
        d={area}
        fill={`url(#${id})`}
        style={{ opacity: mounted ? 1 : 0, transition: "opacity .8s ease .15s" }}
      />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        strokeDasharray={1}
        strokeDashoffset={mounted ? 0 : 1}
        style={{ transition: "stroke-dashoffset 1.1s cubic-bezier(.4,0,.2,1)" }}
      />
      {pts.map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r={i === peakIdx && values[i] > 0 ? 4 : 2.5}
          fill={i === peakIdx && values[i] > 0 ? color : "var(--card)"}
          stroke={color}
          strokeWidth={1.75}
          style={{ opacity: mounted ? 1 : 0, transition: `opacity .3s ease ${0.5 + i * 0.02}s` }}
        />
      ))}
      {/* invisible hover columns with native tooltips */}
      {values.map((v, i) => (
        <rect key={i} x={pad + i * colW} y={pad} width={colW} height={H - 2 * pad} fill="transparent">
          <title>{`${labels[i] ?? ""}: ${formatValue(v)}`}</title>
        </rect>
      ))}
    </svg>
  );
}

/* ------------------------------------------------------------------- pieces */

function StatTile({ icon: Icon, label, value, sub, delay = 0 }: { icon: ElementType; label: string; value: string; sub: string; delay?: number }) {
  return (
    <Reveal delay={delay}>
      <Card className="p-4">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Icon className="h-4 w-4 text-primary" />
          <span className="text-[10.5px] font-medium uppercase tracking-[0.12em]">{label}</span>
        </div>
        <div className="mt-2.5 text-[28px] leading-none font-semibold tabular-nums text-foreground">{value}</div>
        <div className="mt-1.5 text-[11.5px] text-muted-foreground">{sub}</div>
      </Card>
    </Reveal>
  );
}

function SignalBar({ label, value, color }: { label: string; value: number; color: string }) {
  const mounted = useMounted();
  return (
    <div>
      <div className="flex items-center justify-between text-[12px]">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums font-medium text-foreground">{pct(value)}</span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-surface overflow-hidden">
        <div
          className="h-full rounded-full"
          style={{ width: mounted ? `${clamp01(value) * 100}%` : 0, background: color, transition: "width 1s cubic-bezier(.22,1,.36,1)" }}
        />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- page */

function AnalyticsPage() {
  const { activeWorkspace, documents, workspaceThreads } = useMindvault();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [openDoc, setOpenDoc] = useState<OpenDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const back = useBackAgain();
  useEffect(() => {
    if (!activeWorkspace.id) return;
    let cancelled = false;
    setLoading(true);
    setErr(null);
    api
      .getAnalytics(activeWorkspace.id)
      .then((d) => !cancelled && (setData(d), setLoading(false)))
      .catch((e) => !cancelled && (setErr(e?.message ?? String(e)), setLoading(false)));
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace.id, back]);

  // ---- derived metrics (all computed from real data) -----------------------
  const m = useMemo(() => {
    const docs = documents ?? [];
    const totalStorage = docs.reduce((a, d) => a + (d.size || 0), 0);
    const totalPassages = docs.reduce((a, d) => a + (d.chunkCount || 0), 0);
    const indexedDocs = docs.filter((d) => (d.chunkCount || 0) > 0).length;
    const ingestRate = docs.length ? indexedDocs / docs.length : 0;

    const kinds = ["pdf", "text", "audio", "video", "image"] as const;
    const kindAgg = kinds
      .map((k) => {
        const ds = docs.filter((d) => d.kind === k);
        return { kind: k, label: KIND_LABEL[k], color: KIND_COLORS[k], count: ds.length, size: ds.reduce((a, d) => a + (d.size || 0), 0) };
      })
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count);

    // cumulative vault growth by day
    const byDay = new Map<string, number>();
    for (const d of docs) {
      const day = new Date(d.addedAt).toISOString().slice(0, 10);
      byDay.set(day, (byDay.get(day) || 0) + (d.size || 0));
    }
    const days = [...byDay.keys()].sort();
    let cum = 0;
    const growth = days.map((day) => ({ date: day, value: (cum += byDay.get(day) || 0) }));

    const recent = [...docs].sort((a, b) => b.addedAt - a.addedAt).slice(0, 5);

    const grounding = data?.groundingRate ?? 0;
    const coverage = data && data.documentCount > 0 ? (data.documentCount - data.neverCited.length) / data.documentCount : 0;
    const health = docs.length === 0 && !data?.totalAnswers
      ? 0
      : Math.round(100 * (0.5 * grounding + 0.3 * coverage + 0.2 * ingestRate));

    // streak + peak from the 14-day series
    const series = data?.answersPerDay ?? [];
    let streak = 0;
    for (let i = series.length - 1; i >= 0; i--) {
      if (series[i].count > 0) streak++;
      else break;
    }
    const totalInWindow = series.reduce((a, d) => a + d.count, 0);
    const peak = series.reduce((best, d) => (d.count > best.count ? d : best), { date: "", count: 0 });

    return { docs, totalStorage, totalPassages, indexedDocs, ingestRate, kindAgg, growth, recent, grounding, coverage, health, streak, totalInWindow, peak };
  }, [documents, data]);

  const unused = data?.neverCited.length ?? 0;
  const healthVerdict = (h: number) =>
    h >= 85 ? "Excellent — answers are well-grounded and your vault is broadly used."
      : h >= 70 ? `Healthy — most answers cite sources${unused ? `; ${unused === 1 ? "1 document has" : `${unused} documents have`} not been used yet` : ""}.`
        : h >= 50 ? "Fair — grounding and coverage both have room to grow."
          : "Needs attention — many answers go unbacked, or documents are never cited.";

  const hasDocs = (documents?.length ?? 0) > 0;
  const checked = data ? data.statements.supported + data.statements.partial + data.statements.notFound : 0;
  const hasAnswers = (data?.totalAnswers ?? 0) > 0;

  const retr = data?.retrieval ?? { avgSources: 0, avgChunks: 0, fullReadAnswers: 0, searchAnswers: 0, sourcesHistogram: { "1": 0, "2": 0, "3": 0, "4+": 0 } };
  const pathwayTotal = retr.fullReadAnswers + retr.searchAnswers;
  const fullPct = pathwayTotal > 0 ? retr.fullReadAnswers / pathwayTotal : 0;

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-8 py-9">
        {/* header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-3xl font-medium tracking-tight">Analytics</h1>
            <p className="mt-1.5 text-sm text-muted-foreground max-w-2xl">
              How grounded your answers are, what your vault is made of, and which documents your team actually relies on.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-source-foreground/25 bg-source/50 px-2.5 py-1 text-[11px] text-source-foreground">
            <ShieldCheck className="h-3.5 w-3.5" />
            Computed locally · nothing telemetered
          </span>
        </div>

        {loading && (
          <div className="mt-10 flex items-center gap-3 text-sm text-muted-foreground">
            <span className="h-3.5 w-3.5 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
            Crunching your workspace…
          </div>
        )}

        {err && !loading && (
          <div className="mt-10 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            Couldn't load analytics: {err}
          </div>
        )}

        {!loading && !err && data && !hasAnswers && !hasDocs && (
          <Card className="mt-10 p-10 text-center">
            <Boxes className="mx-auto h-8 w-8 text-muted-foreground/50" />
            <p className="mt-3 text-sm text-muted-foreground max-w-sm mx-auto">
              This workspace is empty. Add documents to the Vault and ask a few questions — your grounding, composition, and
              coverage will appear here.
            </p>
          </Card>
        )}

        {!loading && !err && data && (hasAnswers || hasDocs) && (
          <div className="mt-7 space-y-4">
            {/* ---------- HERO: trust ring + vault health -------------------- */}
            <div className="grid gap-4 lg:grid-cols-12">
              <Reveal className="lg:col-span-5">
                <Card className="h-full p-6 flex flex-col items-center justify-center">
                  <ProgressRing value={m.grounding}>
                    <div className="text-[34px] font-semibold tabular-nums leading-none text-foreground">{pct(m.grounding)}</div>
                    <div className="mt-1 text-[11px] uppercase tracking-[0.14em] text-source-foreground">grounded</div>
                  </ProgressRing>
                  <div className="mt-4 text-center">
                    <div className="text-sm font-medium text-foreground">Answers grounded in your vault</div>
                    <div className="mt-0.5 text-[12px] text-muted-foreground">
                      {hasAnswers
                        ? `${fmtNum(data.groundedAnswers)} of ${fmtNum(data.totalAnswers)} answers cited at least one source`
                        : "Ask a question to start measuring grounding"}
                    </div>
                  </div>
                </Card>
              </Reveal>

              <Reveal delay={0.06} className="lg:col-span-7">
                <Card className="h-full p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <Sparkles className="h-4 w-4 text-primary" />
                        <span className="text-[10.5px] font-medium uppercase tracking-[0.12em]">Vault health</span>
                      </div>
                      <div className="mt-2 flex items-end gap-1.5">
                        <span className="text-[44px] leading-none font-semibold tabular-nums text-foreground">{m.health}</span>
                        <span className="mb-1 text-lg text-muted-foreground">/100</span>
                      </div>
                    </div>
                    <div
                      className={cn(
                        "rounded-full px-2.5 py-1 text-[11px] font-medium",
                        m.health >= 70 ? "bg-source/60 text-source-foreground" : m.health >= 50 ? "bg-caution/60 text-caution-foreground" : "bg-destructive/15 text-destructive",
                      )}
                    >
                      {m.health >= 70 ? "Healthy" : m.health >= 50 ? "Fair" : "Attention"}
                    </div>
                  </div>
                  <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">{healthVerdict(m.health)}</p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <SignalBar label="Grounding" value={m.grounding} color="var(--source-foreground)" />
                    <SignalBar label="Coverage" value={m.coverage} color="var(--primary)" />
                    <SignalBar label="Indexing" value={m.ingestRate} color="var(--caution-foreground)" />
                  </div>
                  <p className="mt-3 text-[10.5px] text-muted-foreground/70">
                    A weighted blend of grounding (50%), citation coverage (30%) and successful indexing (20%) — all from your own data.
                  </p>
                </Card>
              </Reveal>
            </div>

            {/* ---------- stat tiles ---------------------------------------- */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatTile icon={MessageSquare} label="Answers" value={fmtNum(data.totalAnswers)} sub={`${fmtNum(workspaceThreads.length)} conversation${workspaceThreads.length === 1 ? "" : "s"}`} delay={0.02} />
              <StatTile icon={Database} label="Documents" value={fmtNum(data.documentCount)} sub={`${fmtNum(m.indexedDocs)} fully indexed`} delay={0.06} />
              <StatTile icon={Layers} label="Passages" value={fmtNum(m.totalPassages)} sub="embedded & searchable" delay={0.1} />
              <StatTile icon={HardDrive} label="Vault size" value={fileSize(m.totalStorage)} sub="kept on the MindVault server" delay={0.14} />
            </div>

            {/* ---------- RAG Triad (the diagnostic split) ----------------- */}
            <Reveal delay={0.03}>
              <div className="pt-2">
                <div className="flex items-center gap-2">
                  <Boxes className="h-4 w-4 text-primary" />
                  <h2 className="font-serif text-lg font-medium tracking-tight">Answer quality</h2>
                </div>
                <p className="mt-0.5 max-w-2xl text-[12px] text-muted-foreground">
                  Did MindVault find the right files, and do its answers keep to what they say?
                </p>
              </div>
            </Reveal>

            <div className="grid gap-4 lg:grid-cols-3">
              {/* Retrieval — real (depth + pathway) */}
              <Reveal delay={0.05}>
                <Card className="h-full p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Layers className="h-4 w-4 text-primary" />
                      <span className="text-[10.5px] font-medium uppercase tracking-[0.12em]">Retrieval</span>
                    </div>
                    <span className="rounded-full bg-source/50 px-2 py-0.5 text-[10px] text-source-foreground">measured</span>
                  </div>
                  <div className="mt-3 flex items-end gap-1.5">
                    <span className="text-[30px] leading-none font-semibold tabular-nums text-foreground">{retr.avgSources.toFixed(1)}</span>
                    <span className="mb-0.5 text-[12px] text-muted-foreground">sources / answer</span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-muted-foreground">≈ {retr.avgChunks.toFixed(1)} passages pulled per grounded answer.</p>
                  <div className="mt-3.5">
                    <div className="text-[11px] text-muted-foreground">Grounding pathway</div>
                    <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-surface">
                      <div style={{ width: `${fullPct * 100}%`, background: "var(--source-foreground)" }} />
                      <div style={{ width: `${(1 - fullPct) * 100}%`, background: "var(--primary)" }} />
                    </div>
                    <div className="mt-1.5 flex items-center gap-3 text-[10.5px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "var(--source-foreground)" }} /> {retr.fullReadAnswers} full-read</span>
                      <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "var(--primary)" }} /> {retr.searchAnswers} via search</span>
                    </div>
                  </div>
                </Card>
              </Reveal>

              {/* Groundedness — real (answer-level) */}
              <Reveal delay={0.08}>
                <Card className="h-full p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <ShieldCheck className="h-4 w-4 text-primary" />
                      <span className="text-[10.5px] font-medium uppercase tracking-[0.12em]">Groundedness</span>
                    </div>
                    <span className="rounded-full bg-source/50 px-2 py-0.5 text-[10px] text-source-foreground">measured</span>
                  </div>
                  <div className="mt-3 flex items-end gap-1.5">
                    <span className="text-[30px] leading-none font-semibold tabular-nums text-foreground">{pct(m.grounding)}</span>
                    <span className="mb-0.5 text-[12px] text-muted-foreground">answers cited a source</span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-muted-foreground">{fmtNum(data.unbackedAnswers)} unbacked — includes clarifying questions & refusals.</p>
                  <div className="mt-3.5">
                    <SignalBar label="Grounded" value={m.grounding} color="var(--source-foreground)" />
                  </div>
                </Card>
              </Reveal>

              {/* Each statement of an answer, checked against the files (the panel under an answer) */}
              <Reveal delay={0.11}>
                <Card className="h-full p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Target className="h-4 w-4 text-primary" />
                      <span className="text-[10.5px] font-medium uppercase tracking-[0.12em]">Statements checked</span>
                    </div>
                    <span className="rounded-full bg-source/50 px-2 py-0.5 text-[10px] text-source-foreground">measured</span>
                  </div>
                  <div className="mt-3 flex items-end gap-1.5">
                    <span className="text-[30px] leading-none font-semibold tabular-nums text-foreground">
                      {checked ? pct(data.statements.supported / checked) : "—"}
                    </span>
                    <span className="mb-0.5 text-[12px] text-muted-foreground">supported by a file</span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-muted-foreground">
                    {checked
                      ? `${fmtNum(checked)} statement${checked === 1 ? "" : "s"} in all answers, each compared with the files.`
                      : "Appears once an answer has statements to check."}
                  </p>
                  {checked > 0 && (
                    <div className="mt-3.5 space-y-2">
                      <SignalBar label={`Partly found (${fmtNum(data.statements.partial)})`} value={data.statements.partial / checked} color="var(--caution-foreground)" />
                      <SignalBar label={`Not found (${fmtNum(data.statements.notFound)})`} value={data.statements.notFound / checked} color="var(--destructive)" />
                    </div>
                  )}
                </Card>
              </Reveal>
            </div>

            {/* Retrieval depth distribution */}
            <Reveal delay={0.06}>
              <Card className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-semibold">Sources per answer</h3>
                  </div>
                  <span className="text-[11px] text-muted-foreground">how many documents each grounded answer drew on</span>
                </div>
                {pathwayTotal > 0 ? (
                  <div className="mt-4 grid grid-cols-4 gap-4">
                    {(["1", "2", "3", "4+"] as const).map((k) => {
                      const v = retr.sourcesHistogram[k];
                      const max = Math.max(...Object.values(retr.sourcesHistogram), 1);
                      return (
                        <div key={k} className="text-center">
                          <div className="flex h-20 items-end justify-center" title={`${v} answer${v === 1 ? "" : "s"} cited ${k} source${k === "1" ? "" : "s"}`}>
                            <SegColumn value={v / max} />
                          </div>
                          <div className="mt-1.5 text-[14px] font-medium tabular-nums text-foreground">{fmtNum(v)}</div>
                          <div className="text-[10.5px] text-muted-foreground">{k} source{k === "1" ? "" : "s"}</div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-3 py-6 text-center text-[13px] text-muted-foreground">No grounded answers yet.</div>
                )}
              </Card>
            </Reveal>

            {/* ---------- answer volume ------------------------------------ */}
            <Reveal delay={0.05}>
              <Card className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-semibold">Answer volume</h3>
                    <span className="text-[11px] text-muted-foreground">· last 14 days</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-muted-foreground">
                      <MessageSquare className="h-3 w-3" /> {fmtNum(m.totalInWindow)} total
                    </span>
                    {m.peak.count > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-muted-foreground">
                        <Target className="h-3 w-3" /> peak {m.peak.count} · {fmtDay(m.peak.date)}
                      </span>
                    )}
                    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5", m.streak > 0 ? "bg-caution/50 text-caution-foreground" : "bg-surface text-muted-foreground")}>
                      <Flame className="h-3 w-3" /> {m.streak}-day streak
                    </span>
                  </div>
                </div>
                <div className="mt-4">
                  {m.totalInWindow > 0 ? (
                    <AreaChart
                      values={data.answersPerDay.map((d) => d.count)}
                      labels={data.answersPerDay.map((d) => fmtDay(d.date))}
                      formatValue={(v) => `${v} answer${v === 1 ? "" : "s"}`}
                    />
                  ) : (
                    <div className="py-10 text-center text-[13px] text-muted-foreground">No answers in the last 14 days.</div>
                  )}
                </div>
              </Card>
            </Reveal>

            {/* ---------- composition + growth ----------------------------- */}
            <div className="grid gap-4 lg:grid-cols-2">
              <Reveal delay={0.05}>
                <Card className="h-full p-6">
                  <div className="flex items-center gap-2">
                    <Boxes className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-semibold">Vault composition</h3>
                  </div>
                  {m.kindAgg.length > 0 ? (
                    <div className="mt-4 flex items-center gap-6">
                      <Donut segments={m.kindAgg.map((k) => ({ color: k.color, value: k.count }))}>
                        <div className="text-2xl font-semibold tabular-nums leading-none text-foreground">{fmtNum(m.docs.length)}</div>
                        <div className="text-[10px] uppercase tracking-wider text-muted-foreground">files</div>
                      </Donut>
                      <div className="flex-1 space-y-2 min-w-0">
                        {m.kindAgg.map((k) => (
                          <div key={k.kind} className="flex items-center gap-2.5 text-[12.5px]">
                            <span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ background: k.color }} />
                            <span className="text-foreground">{k.label}</span>
                            <span className="ml-auto tabular-nums text-muted-foreground">{k.count}</span>
                            <span className="w-14 text-right tabular-nums text-muted-foreground/70">{fileSize(k.size)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 py-8 text-center text-[13px] text-muted-foreground">No documents yet.</div>
                  )}
                </Card>
              </Reveal>

              <Reveal delay={0.09}>
                <Card className="h-full p-6">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-semibold">Knowledge growth</h3>
                  </div>
                  {m.growth.length >= 2 ? (
                    <>
                      <div className="mt-1 text-[11px] text-muted-foreground">
                        {fmtDay(m.growth[0].date)} → {fmtDay(m.growth[m.growth.length - 1].date)} · {fileSize(m.totalStorage)} retained
                      </div>
                      <div className="mt-3">
                        <AreaChart
                          values={m.growth.map((g) => g.value)}
                          labels={m.growth.map((g) => fmtDay(g.date))}
                          height={150}
                          color="var(--source-foreground)"
                          formatValue={(v) => fileSize(v)}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="mt-3 space-y-2">
                      <div className="text-[11px] text-muted-foreground">Recently added</div>
                      {m.recent.length === 0 && <div className="py-6 text-center text-[13px] text-muted-foreground">No documents yet.</div>}
                      {m.recent.map((d) => (
                        <div key={d.id} className="flex items-center gap-2 text-[12.5px]">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
                          <span className="truncate text-foreground">{d.name}</span>
                          <span className="ml-auto shrink-0 tabular-nums text-muted-foreground/70">{fileSize(d.size)}</span>
                          <span className="w-16 shrink-0 text-right text-muted-foreground/60">{relTime(d.addedAt)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </Reveal>
            </div>

            {/* ---------- most-relied + coverage --------------------------- */}
            <div className="grid gap-4 lg:grid-cols-2">
              <Reveal delay={0.05}>
                <Card className="h-full p-6">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-semibold">Most relied-upon documents</h3>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">What your answers actually cite.</p>
                  <div className="mt-4 space-y-3">
                    {data.topCited.length === 0 && <div className="py-6 text-center text-[13px] text-muted-foreground">No citations yet.</div>}
                    {data.topCited.slice(0, 6).map((d, i) => {
                      const max = data.topCited[0]?.answers || 1;
                      return (
                        <div key={d.documentId}>
                          <div className="flex items-center justify-between gap-3">
                            <span className="flex items-center gap-2 min-w-0 text-[13px]">
                              <span className="w-4 shrink-0 text-center text-[11px] tabular-nums text-muted-foreground/60">{i + 1}</span>
                              <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
                              <button type="button" onClick={() => setOpenDoc({ documentId: d.documentId, filename: d.filename })} title={`Open ${d.filename}`} className="truncate text-left text-foreground underline-offset-2 hover:underline">{d.filename}</button>
                            </span>
                            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                              {d.answers} answer{d.answers === 1 ? "" : "s"}
                            </span>
                          </div>
                          <div className="mt-1 ml-6 h-1.5 rounded-full bg-surface overflow-hidden">
                            <SegBar value={(d.answers / max)} delay={i * 0.05} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              </Reveal>

              <Reveal delay={0.09}>
                <Card className="h-full p-6">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-primary" />
                      <h3 className="text-sm font-semibold">Coverage</h3>
                    </div>
                    <ProgressRing value={m.coverage} size={56} stroke={6} color="var(--caution-foreground)">
                      <span className="text-[12px] font-semibold tabular-nums text-foreground">{pct(m.coverage)}</span>
                    </ProgressRing>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {data.documentCount - data.neverCited.length} of {data.documentCount} documents have been cited at least once.
                  </p>
                  <div className="mt-3 space-y-1.5">
                    {data.neverCited.length === 0 ? (
                      <div className="flex items-center gap-2 text-[13px] text-source-foreground">
                        <CheckCircle2 className="h-4 w-4" /> Every document has been cited at least once.
                      </div>
                    ) : (
                      <>
                        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Never cited</div>
                        {data.neverCited.slice(0, 8).map((d) => (
                          <div key={d.documentId} className="flex items-center gap-2 text-[12.5px]">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                            <button type="button" onClick={() => setOpenDoc({ documentId: d.documentId, filename: d.filename })} title={`Open ${d.filename}`} className="truncate text-left text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">{d.filename}</button>
                          </div>
                        ))}
                        {data.neverCited.length > 8 && (
                          <div className="text-[11px] text-muted-foreground/70">+{data.neverCited.length - 8} more untouched</div>
                        )}
                      </>
                    )}
                  </div>
                </Card>
              </Reveal>
            </div>

            <div className="pt-1 text-center text-[10px] uppercase tracking-[0.18em] text-muted-foreground/50">
              {activeWorkspace.name} · Grounded in your vault
            </div>
          </div>
        )}
      </div>
      <DocReader doc={openDoc} onClose={() => setOpenDoc(null)} />
    </div>
  );
}

/** Animated bar fill for the citation ranking. */
function SegBar({ value, delay = 0 }: { value: number; delay?: number }) {
  const mounted = useMounted();
  return (
    <div
      className="h-full rounded-full bg-primary/70"
      style={{ width: mounted ? `${clamp01(value) * 100}%` : 0, transition: `width .9s cubic-bezier(.22,1,.36,1) ${delay}s` }}
    />
  );
}

/** Animated vertical column (retrieval-depth histogram). */
function SegColumn({ value }: { value: number }) {
  const mounted = useMounted();
  return (
    <div
      className="w-9 rounded-t-md bg-primary/70"
      style={{ height: mounted ? `${Math.max(clamp01(value) * 100, value > 0 ? 6 : 2)}%` : 0, transition: "height .9s cubic-bezier(.22,1,.36,1)" }}
    />
  );
}
