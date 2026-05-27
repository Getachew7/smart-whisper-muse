import { createFileRoute } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { MessageSquare, Database, Zap, Clock } from "lucide-react";
import { useMindvault } from "@/context/MindvaultContext";

export const Route = createFileRoute("/analytics")({
  head: () => ({
    meta: [
      { title: "Analytics — MINDVAULT" },
      { name: "description", content: "Usage analytics for your private knowledge OS — queries, retrievals, and ingestion throughput." },
      { property: "og:title", content: "Analytics — MINDVAULT" },
      { property: "og:description", content: "Track your AI knowledge workflow." },
    ],
  }),
  component: AnalyticsPage,
});

function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(...values, 1);
  const w = 100, h = 32;
  const step = w / (values.length - 1);
  const points = values.map((v, i) => `${i * step},${h - (v / max) * h}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-10 text-primary">
      <defs>
        <linearGradient id="sg" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.5" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <polygon points={`0,${h} ${points} ${w},${h}`} fill="url(#sg)" />
    </svg>
  );
}

function Stat({ icon: Icon, label, value, sub, series }: { icon: any; label: string; value: string; sub: string; series: number[] }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-border bg-card p-5">
      <div className="flex items-center justify-between">
        <div className="h-9 w-9 rounded-lg bg-surface border border-border flex items-center justify-center">
          <Icon className="h-4 w-4 text-primary" />
        </div>
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      </div>
      <div className="mt-4 text-3xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground mt-1">{sub}</div>
      <div className="mt-3"><Sparkline values={series} /></div>
    </motion.div>
  );
}

function AnalyticsPage() {
  const { documents, messages } = useMindvault();
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-8 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Analytics</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Local-first usage. Nothing telemetered, ever.</p>

        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <Stat icon={MessageSquare} label="Queries" value={String(messages.filter(m => m.role === "user").length)} sub="this session" series={[3,5,4,7,6,9,8,11,10]} />
          <Stat icon={Database} label="Indexed" value={String(documents.length)} sub="documents" series={[1,2,2,3,4,4,5,6,6]} />
          <Stat icon={Zap} label="Retrievals" value="128" sub="top-k searches" series={[8,11,9,14,12,17,15,19,22]} />
          <Stat icon={Clock} label="Avg latency" value="412ms" sub="end-to-end" series={[20,18,22,16,15,14,12,11,10]} />
        </div>

        <div className="mt-6 rounded-2xl border border-border bg-card p-6">
          <h3 className="text-sm font-semibold">Recent activity</h3>
          <div className="mt-4 space-y-3">
            {documents.slice(0, 5).map((d) => (
              <div key={d.id} className="flex items-center justify-between py-2 border-b border-border/60 last:border-0">
                <div className="min-w-0">
                  <div className="text-sm truncate">{d.name}</div>
                  <div className="text-[11px] text-muted-foreground">{d.category}</div>
                </div>
                <span className="text-[11px] text-muted-foreground">Indexed</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
