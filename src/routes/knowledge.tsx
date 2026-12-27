import { createFileRoute } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { FileText, FileAudio, FileVideo, Search, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useMindvault, Document, FileKind } from "@/context/MindvaultContext";
import { DocReader, OpenDoc } from "@/components/DocReader";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fileSize } from "@/lib/file-size";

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
  Finance: "bg-[#e8ebe0] text-[#4f6138] border-[#d0d6c4]",
  "Meeting Notes": "bg-[#e4e7ec] text-[#4b566a] border-[#cfd4dc]",
  Strategy: "bg-[#ece4ec] text-[#62506a] border-[#d8cdd8]",
  Engineering: "bg-[#f1e9d8] text-[#6e5a2f] border-[#e0d4ba]",
  Research: "bg-[#efe2e0] text-[#6e4a47] border-[#dccccb]",
  Personal: "bg-[#dfeae8] text-[#3f5f5a] border-[#cadcd8]",
  General: "bg-muted text-muted-foreground border-border",
};

function DocCard({ doc, index, tinted, onOpen }: { doc: Document; index: number; tinted: boolean; onOpen?: () => void }) {
  const Icon = iconFor(doc.kind);
  const catClass = tinted
    ? CATEGORY_COLORS[doc.category] ?? CATEGORY_COLORS.General
    : CATEGORY_COLORS.General;
  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.03, 0.4) }}
      whileHover={{ y: -3 }}
      onClick={onOpen}
      className="group cursor-pointer rounded-2xl border border-border bg-card p-4 hover:border-primary/40 transition-all"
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
        <span className="tabular-nums">{fileSize(doc.size)}</span>
      </div>
    </motion.article>
  );
}

function KnowledgePage() {
  const { documents } = useMindvault();
  const [openDoc, setOpenDoc] = useState<OpenDoc | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | FileKind>("all");

  // Reversible category tints. Default on; read the saved preference on the
  // client only (keeps SSR output stable, avoids a hydration mismatch).
  const [tinted, setTinted] = useState(true);
  useEffect(() => {
    try {
      const v = localStorage.getItem("mv-category-tint");
      if (v !== null) setTinted(v === "1");
    } catch {
      /* ignore */
    }
  }, []);
  const toggleTint = () =>
    setTinted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("mv-category-tint", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });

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
            <h1 className="font-serif text-3xl font-medium tracking-tight">Knowledge Base</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">{documents.length} {documents.length === 1 ? "document" : "documents"} in your private vault.</p>
          </div>
          <button className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3 py-2 text-sm">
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
          <button
            type="button"
            onClick={toggleTint}
            aria-pressed={tinted}
            title={tinted ? "Category colors on — click for a neutral look" : "Category colors off — click to tint"}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 h-10 text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            <span className={`h-3 w-3 rounded-full border ${tinted ? "bg-[#e8ebe0] border-[#d0d6c4]" : "bg-muted border-border"}`} />
            {tinted ? "Tinted" : "Neutral"}
          </button>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-12 text-center">
            <div className="mx-auto h-12 w-12 rounded-xl bg-primary/20 border border-primary/30 flex items-center justify-center mb-3">
              <FileText className="h-5 w-5 text-primary" />
            </div>
            <div className="text-sm font-medium">No documents match</div>
            <div className="text-xs text-muted-foreground mt-1">Try a different search or drop new files into the vault.</div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map((d, i) => <DocCard key={d.id} doc={d} index={i} tinted={tinted} onOpen={() => setOpenDoc({ documentId: d.id, filename: d.name })} />)}
          </div>
        )}
      </div>

      <DocReader doc={openDoc} onClose={() => setOpenDoc(null)} />
    </div>
  );
}
