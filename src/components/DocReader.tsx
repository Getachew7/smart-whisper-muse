import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, BookOpen, Loader2, AlertCircle, ChevronUp, ChevronDown, Search } from "lucide-react";
import * as api from "@/lib/api/mindvault";
import { buildHighlightRegex, HighlightedText } from "@/lib/highlight";
import { cn } from "@/lib/utils";

export interface OpenDoc {
  documentId: string;
  filename: string;
  /** The cited passages to scroll to / mark (chunk-level). Empty for read-in-full sources. */
  targets?: string[];
  /** Exact cited chunk_index values (preferred over text matching when present). */
  targetIndexes?: number[];
  /** The user's question, for term highlighting. */
  query?: string;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Renders text with find-in-document matches highlighted. Matches are numbered
// globally via startIndex (the running match count from earlier chunks) so the
// active one can be ringed and scrolled to.
function FindMarkedText({
  text,
  term,
  startIndex,
  activeIndex,
  activeRef,
}: {
  text: string;
  term: string;
  startIndex: number;
  activeIndex: number;
  activeRef: { current: HTMLElement | null };
}) {
  if (!term) return <>{text}</>;
  const re = new RegExp(escapeRegExp(term), "gi");
  const nodes: ReactNode[] = [];
  let last = 0;
  let ord = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const isActive = startIndex + ord === activeIndex;
    nodes.push(
      <mark
        key={`${m.index}-find`}
        ref={isActive ? (el: HTMLElement | null) => { activeRef.current = el; } : undefined}
        className={cn(
          "rounded-[2px] px-0.5",
          isActive ? "bg-primary text-primary-foreground" : "bg-primary/25 text-foreground",
        )}
      >
        {m[0]}
      </mark>,
    );
    last = m.index + m[0].length;
    ord++;
    if (m.index === re.lastIndex) re.lastIndex++;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}

export function DocReader({ doc, onClose }: { doc: OpenDoc | null; onClose: () => void }) {
  const [data, setData] = useState<api.DocText | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [activeTarget, setActiveTarget] = useState(0); // index into matchedIdxs
  const [find, setFind] = useState("");
  const [activeMatch, setActiveMatch] = useState(0); // global find-match index
  const cache = useRef<Map<string, api.DocText>>(new Map());
  const chunkRefs = useRef<Map<number, HTMLDivElement | null>>(new Map());
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeMatchRef = useRef<HTMLElement | null>(null);

  const open = !!doc;

  // Fetch the document text (cached per id) whenever the opened doc changes.
  useEffect(() => {
    if (!doc) return;
    const id = doc.documentId;
    setError(null);
    const cached = cache.current.get(id);
    if (cached) {
      setData(cached);
      setLoading(false);
      return;
    }
    setData(null);
    setLoading(true);
    let cancelled = false;
    api
      .getDocumentText(id)
      .then((d) => {
        if (cancelled) return;
        cache.current.set(id, d);
        setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load document");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.documentId, reloadKey]);

  // Reset the active cited passage when the opened document changes.
  useEffect(() => {
    setActiveTarget(0);
  }, [doc?.documentId]);

  // Esc closes; lock body scroll while the panel is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  // Locate each cited passage: our popover passages are normalized prefixes of
  // the full chunks, so collapse whitespace on both sides and prefix/substring
  // match. Collect the matching chunk indices (deduped, ascending).
  const chunks = data?.chunks ?? [];
  const targets = doc?.targets ?? [];
  const targetIndexes = doc?.targetIndexes ?? [];
  // matchedIdxs are chunk_index VALUES (not array positions) so they line up
  // with chunkRefs and the per-chunk `chunkIndex`. Prefer exact indices from
  // retrieval; fall back to matching the cited passage text (old data).
  const matchedIdxs: number[] = (() => {
    if (!chunks.length) return [];
    if (targetIndexes.length) {
      const want = new Set(targetIndexes);
      return chunks.map((c) => c.chunkIndex).filter((ci) => want.has(ci)).sort((a, b) => a - b);
    }
    if (!targets.length) return [];
    const found = new Set<number>();
    for (const t of targets) {
      const tn = norm(t.replace(/…+$/, ""));
      if (!tn) continue;
      const hit = chunks.find((c) => {
        const n = norm(c.text);
        return n.startsWith(tn) || n.includes(tn);
      });
      if (hit) found.add(hit.chunkIndex);
    }
    return Array.from(found).sort((a, b) => a - b);
  })();
  const matchedSet = new Set(matchedIdxs);
  const noMatch = (targets.length > 0 || targetIndexes.length > 0) && matchedIdxs.length === 0;
  const activeChunkIdx =
    matchedIdxs.length > 0 ? matchedIdxs[Math.min(activeTarget, matchedIdxs.length - 1)] : -1;
  const highlight = buildHighlightRegex(doc?.query);

  // Chunkers overlap adjacent chunks (the tail of one repeats at the head of
  // the next), which shows up as duplicated text between blocks. For display,
  // trim the overlapping suffix from the EARLIER chunk so the later (often the
  // cited) block keeps its full heading. Matching above still uses full text.
  const displayTexts = useMemo(() => {
    const cs = data?.chunks ?? [];
    const MAX_OVERLAP = 1000;
    const MIN_OVERLAP = 24;
    return cs.map((c, i) => {
      const next = cs[i + 1]?.text;
      if (!next) return c.text;
      const a = c.text;
      const maxK = Math.min(MAX_OVERLAP, a.length, next.length);
      for (let k = maxK; k >= MIN_OVERLAP; k--) {
        if (a.endsWith(next.slice(0, k))) {
          return a.slice(0, a.length - k).replace(/\s+$/, "");
        }
      }
      return a;
    });
  }, [data]);

  // Find-in-document: count matches per displayed chunk so they can be numbered
  // globally (for the counter + prev/next). Empty box → query-term highlight;
  // active box → find matches take over the in-text highlighting.
  const findTerm = find.trim();
  const findCounts = useMemo(() => {
    if (!findTerm) return [] as number[];
    const re = new RegExp(escapeRegExp(findTerm), "gi");
    return displayTexts.map((t) => (t.match(re) || []).length);
  }, [displayTexts, findTerm]);
  const totalFinds = findCounts.reduce((a, b) => a + b, 0);
  const findStartIndex = (i: number) => findCounts.slice(0, i).reduce((a, b) => a + b, 0);

  // Bring the active cited passage into view (on load, and on prev/next).
  useEffect(() => {
    if (!data) return;
    const t = window.setTimeout(() => {
      const el = activeChunkIdx >= 0 ? chunkRefs.current.get(activeChunkIdx) : null;
      if (el) {
        el.scrollIntoView({ block: "center", behavior: "auto" });
      } else if (scrollRef.current) {
        scrollRef.current.scrollTop = 0;
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [data, activeChunkIdx]);

  // Reset find position when the query or document changes.
  useEffect(() => {
    setActiveMatch(0);
  }, [findTerm, doc?.documentId]);

  // Scroll the active find match into view (on type and on prev/next).
  useEffect(() => {
    if (!findTerm || totalFinds === 0) return;
    const t = window.setTimeout(() => {
      activeMatchRef.current?.scrollIntoView({ block: "center", behavior: "auto" });
    }, 30);
    return () => window.clearTimeout(t);
  }, [findTerm, activeMatch, totalFinds]);

  const go = (delta: number) =>
    setActiveTarget((i) => {
      const n = matchedIdxs.length;
      if (n === 0) return 0;
      return (i + delta + n) % n;
    });

  const goFind = (delta: number) =>
    setActiveMatch((i) => (totalFinds === 0 ? 0 : (i + delta + totalFinds) % totalFinds));

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="docreader-backdrop"
          className="fixed inset-0 z-40 bg-foreground/20 backdrop-blur-[2px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
        />
      )}
      {open && (
        <motion.aside
          key="docreader-panel"
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-border bg-surface shadow-elegant sm:max-w-[560px]"
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", stiffness: 360, damping: 38 }}
          role="dialog"
          aria-modal="true"
          aria-label={`Document: ${doc?.filename ?? ""}`}
        >
          {/* Header */}
          <div className="border-b border-border">
            <div className="flex items-start gap-3 px-5 pt-4 pb-2">
              <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <h2
                className="min-w-0 flex-1 truncate font-serif text-[15px] leading-snug text-foreground"
                title={doc?.filename}
              >
                {doc?.filename}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close document"
                className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-3 px-5 pb-3">
              <p className="text-[11px] text-muted-foreground">
                {loading
                  ? "Loading…"
                  : error
                  ? "Couldn’t load"
                  : `${chunks.length} passage${chunks.length === 1 ? "" : "s"} · indexed text`}
              </p>
              {matchedIdxs.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-source-foreground">
                    Cited {activeTarget + 1} / {matchedIdxs.length}
                  </span>
                  {matchedIdxs.length > 1 && (
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => go(-1)}
                        aria-label="Previous cited passage"
                        className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <ChevronUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => go(1)}
                        aria-label="Next cited passage"
                        className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
            {chunks.length > 0 && (
              <div className="flex items-center gap-2 border-t border-border/60 px-5 py-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <input
                  type="text"
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                  placeholder="Find in document"
                  aria-label="Find in document"
                  className="min-w-0 flex-1 bg-transparent text-[12px] text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
                {findTerm && (
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      {totalFinds === 0 ? "0/0" : `${activeMatch + 1}/${totalFinds}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => goFind(-1)}
                      disabled={totalFinds === 0}
                      aria-label="Previous match"
                      className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => goFind(1)}
                      disabled={totalFinds === 0}
                      aria-label="Next match"
                      className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setFind("")}
                      aria-label="Clear find"
                      className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Body */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4">
            {loading && (
              <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading document…
              </div>
            )}

            {error && !loading && (
              <div className="flex flex-col items-start gap-3 py-8">
                <div className="flex items-center gap-2 text-sm text-destructive">
                  <AlertCircle className="h-4 w-4" />
                  {error}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (doc) cache.current.delete(doc.documentId);
                    setReloadKey((k) => k + 1);
                  }}
                  className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  Try again
                </button>
              </div>
            )}

            {!loading && !error && chunks.length === 0 && (
              <div className="py-10 text-sm text-muted-foreground">
                No indexed text yet — this document may still be processing, or it produced no
                extractable text.
              </div>
            )}

            {!loading && !error && chunks.length > 0 && (
              <div className="space-y-3">
                {noMatch && (
                  <p className="rounded-md bg-caution px-3 py-2 text-[11px] text-caution-foreground">
                    Couldn’t pinpoint the exact cited passage{targets.length > 1 ? "s" : ""} here; the
                    matching terms are highlighted below.
                  </p>
                )}
                {chunks.map((c, i) => {
                  const isCited = matchedSet.has(c.chunkIndex);
                  const isActive = c.chunkIndex === activeChunkIdx;
                  return (
                    <div
                      key={c.chunkIndex}
                      ref={(el) => {
                        if (isCited) chunkRefs.current.set(c.chunkIndex, el);
                      }}
                      className={cn(
                        "scroll-mt-4 rounded-md px-3 py-2 text-[13.5px] leading-[1.7] text-foreground/90 transition-colors",
                        isCited && "border-l-2 border-source-foreground bg-source/50",
                        isActive && "ring-1 ring-source-foreground/50",
                      )}
                    >
                      {isCited && (
                        <div className="mb-1 inline-flex items-center gap-1 rounded-sm bg-source-foreground/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-source-foreground">
                          Cited passage
                        </div>
                      )}
                      <div className="whitespace-pre-wrap break-words">
                        {findTerm ? (
                          <FindMarkedText
                            text={displayTexts[i] ?? c.text}
                            term={findTerm}
                            startIndex={findStartIndex(i)}
                            activeIndex={activeMatch}
                            activeRef={activeMatchRef}
                          />
                        ) : (
                          <HighlightedText text={displayTexts[i] ?? c.text} re={highlight} />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
