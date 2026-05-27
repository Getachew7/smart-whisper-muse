import { createFileRoute } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { FileText, FileAudio, FileVideo, Search, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useMindvault, Document, FileKind } from "@/context/MindvaultContext";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/knowledge")({
  head: () => ({
    meta: [
      { title: "Knowledge Base — MINDVAULT" },
      { name: "description", content: "Browse every document, transcript, and note ingested into your local vault." },
      { property: "og:title", content: "Knowledge Base — MINDVAULT" },
      { property: "og:description", content: "Your full private knowledge graph at a glance." },
    ],
  }),
  component: KnowledgePage,
});

function iconFor(k: FileKind) {
  if (k === "audio") return FileAudio;
  if (k === "video") return FileVideo;
  return FileText;
}

function relativeTime(ts: number) {
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

const CATEGORY_COLORS: Record<string, string> = {
  Finance: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  "Meeting Notes": "bg-sky-500/15 text-sky-300 border-sky-500/30",
  Strategy: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  Engineering: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  Research: "bg-pink-500/15 text-pink-300 border-pink-500/30",
  Personal: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  General: "bg-muted text-muted-foreground border-border",
};

function DocCard({ doc, index }: { doc: Document; index: number }) {
  const Icon = iconFor(doc.kind);
  const catClass = CATEGORY_COLORS[doc.category] ?? CATEGORY_COLORS.General;
  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.03, 0.4) }}
      whileHover={{ y: -3 }}
      className="group rounded-2xl border border-border bg-card p-4 hover:border-primary/40 hover:shadow-glow transition-all"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="h-9 w-9 rounded-lg bg-surface border border-border flex items-center justify-center">
          <Icon className="h-4 w-4 text-primary" />
        </div>
        <span className={`text-[10px] uppercase tracking-wider rounded-full border px-2 py-0.5 ${catClass}`}>
          {doc.category}
        </span>
      </div>
      <h3 className="mt-3 text-sm font-semibold truncate">{doc.name}</h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground line-clamp-3">{doc.summary}</p>
      <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{relativeTime(doc.addedAt)}</span>
        <span className="tabular-nums">{(doc.size / 1024).toFixed(0)} KB</span>
      </div>
    </motion.article>
  );
}

function KnowledgePage() {
  const { documents } = useMindvault();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | FileKind>("all");

  const filtered = useMemo(() => {
    return documents.filter((d) => {
      if (filter !== "all" && d.kind !== filter) return false;
      if (query && !`${d.name} ${d.summary} ${d.category}`.toLowerCase().includes(query.toLowerCase())) return false;
      return true;
    });
  }, [documents, query, filter]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-8 py-10">
        <div className="flex items-end justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Knowledge Base</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">{documents.length} documents indexed in your private vault.</p>
          </div>
          <button className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-gradient-violet text-primary-foreground shadow-glow px-3 py-2 text-sm">
            <Plus className="h-3.5 w-3.5" /> New collection
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your knowledge…" className="pl-9 bg-surface border-border h-10" />
          </div>
          <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
            <TabsList className="bg-surface border border-border">
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="pdf">PDF</TabsTrigger>
              <TabsTrigger value="text">Text</TabsTrigger>
              <TabsTrigger value="audio">Audio</TabsTrigger>
              <TabsTrigger value="video">Video</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-12 text-center">
            <div className="mx-auto h-12 w-12 rounded-xl bg-gradient-violet/20 border border-primary/30 flex items-center justify-center mb-3">
              <FileText className="h-5 w-5 text-primary" />
            </div>
            <div className="text-sm font-medium">No documents match</div>
            <div className="text-xs text-muted-foreground mt-1">Try a different search or drop new files into the vault.</div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map((d, i) => <DocCard key={d.id} doc={d} index={i} />)}
          </div>
        )}
      </div>
    </div>
  );
}
