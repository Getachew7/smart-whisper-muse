import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, BookOpen, Loader2, AlertCircle, ChevronUp, ChevronDown, Search, Download } from "lucide-react";
import * as api from "@/lib/api/mindvault";
import { safeHtml } from "@/lib/safe-html";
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

// Drag-to-resize bounds for the reader panel (desktop). Width persists in
// localStorage; clamped so it can't get uselessly thin or cover the whole screen.
const READER_MIN_W = 380;
const READER_DEFAULT_W = 560;
const READER_MAX_W_FRAC = 0.85; // at most 85% of the viewport width
const READER_WIDTH_KEY = "mv-reader-width";

// Per-sheet row cap when rendering an .xlsx in the reader (it's a viewer, not an
// analysis tool — query_table handles big aggregations). Download gets everything.
const XLSX_MAX_ROWS = 1000;
const MV_TABLE_CSS =
  ".mv-csv{border-collapse:collapse;width:100%}.mv-csv th,.mv-csv td{border:1px solid var(--border);padding:5px 9px;text-align:left;vertical-align:top;white-space:nowrap}.mv-csv th{background:var(--surface);font-weight:600;position:sticky;top:0}.mv-csv tr:nth-child(even) td{background:color-mix(in srgb,var(--surface) 50%,transparent)}";

// How a file's retained original should be rendered, derived from its extension.
// "textlike" (txt/pptx/unknown) keeps the indexed-text view and just offers a
// download; the others render the real file when an original exists.
type OrigKind = "image" | "pdf" | "docx" | "audio" | "video" | "markdown" | "csv" | "xlsx" | "textlike";
function origKindFromName(filename: string): OrigKind {
  const ext = (filename.toLowerCase().split(".").pop() || "").trim();
  if (["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"].includes(ext)) return "image";
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (["md", "markdown"].includes(ext)) return "markdown";
  if (ext === "csv") return "csv";
  if (["xlsx", "xlsm", "xls"].includes(ext)) return "xlsx";
  if (["mp3", "wav", "m4a", "ogg", "aac", "flac"].includes(ext)) return "audio";
  if (["mp4", "webm", "mov", "mkv"].includes(ext)) return "video";
  return "textlike";
}

// Minimal RFC-4180-ish CSV parser: handles quoted fields, escaped quotes, and
// commas/newlines inside quotes. Good enough to render a readable table.
function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") {
      field += c;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// Styling for the HTML mammoth produces from a .docx. Scoped to .docx-render and
// driven by theme variables so it stays readable in light and dark.
const DOCX_CSS = `
.docx-render { color: var(--foreground); font-size: 14px; line-height: 1.7; word-break: break-word; }
.docx-render p { margin: 0 0 0.7em; }
.docx-render h1 { font-size: 1.45em; font-weight: 600; line-height: 1.3; margin: 1em 0 0.5em; }
.docx-render h2 { font-size: 1.2em; font-weight: 600; line-height: 1.3; margin: 1em 0 0.4em; }
.docx-render h3 { font-size: 1.05em; font-weight: 600; margin: 0.8em 0 0.3em; }
.docx-render ul { list-style: disc outside; margin: 0 0 0.7em; padding-left: 2em; }
.docx-render ol { list-style: decimal outside; margin: 0 0 0.7em; padding-left: 2em; }
.docx-render ul ul { list-style: circle outside; }
.docx-render ol ol { list-style: lower-alpha outside; }
.docx-render li { margin: 0.2em 0; padding-left: 0.2em; }
.docx-render table { border-collapse: collapse; width: 100%; margin: 0.8em 0; font-size: 0.95em; }
.docx-render td, .docx-render th { border: 1px solid var(--border); padding: 6px 10px; text-align: left; vertical-align: top; }
.docx-render th { background: var(--surface); font-weight: 600; }
.docx-render a { color: var(--primary); text-decoration: underline; }
.docx-render img { max-width: 100%; height: auto; }
.docx-render strong { font-weight: 600; }
.docx-render em { font-style: italic; }
.docx-render .mv-cited-block { background-color: var(--source); border-left: 2px solid var(--source-foreground); padding-left: 8px; margin-left: -10px; border-radius: 2px; }
`;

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

  // --- Original-file rendering (docx/pdf/image/audio/video/markdown/csv) ---
  const [orig, setOrig] = useState<{
    status: "loading" | "ready" | "none";
    pdfUrl?: string;
    docxHtml?: string; // from mammoth (.docx) or marked (.md), always through safeHtml
    csvRows?: string[][];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    xlsxSheets?: { name: string; rows: any[][] }[];
    reason?: "no-original" | "render-failed";
    detail?: string; // error detail shown in the fallback note when render fails
  }>({ status: "loading" });
  const [hasOriginal, setHasOriginal] = useState(false);
  const [activeSheet, setActiveSheet] = useState(0); // selected xlsx sheet
  const pdfUrlRef = useRef<string | null>(null);
  const docxRef = useRef<HTMLDivElement | null>(null);
  const origKind = useMemo<OrigKind>(
    () => (doc ? origKindFromName(doc.filename) : "textlike"),
    [doc?.filename],
  );
  // Citation opens carry cited passages. We now render the real original for
  // docx/pdf even then (verification deserves the true source): docx highlights
  // the cited paragraph in-place; pdf shows a cited-excerpt banner since its
  // viewer can't be marked. Documents with no retained original still fall back
  // to the chunk view, which keeps its own cited-passage highlight.
  const hasCitation = (doc?.targets?.length ?? 0) > 0 || (doc?.targetIndexes?.length ?? 0) > 0;
  const willRenderOriginal =
    origKind === "image" ||
    origKind === "audio" ||
    origKind === "video" ||
    origKind === "pdf" ||
    origKind === "docx" ||
    origKind === "markdown" ||
    origKind === "csv" ||
    origKind === "xlsx";

  // Show the rendered original vs. the indexed-text (chunk) view. Media keeps the
  // chunk text below as a transcript; image/pdf/docx replace it entirely. Declared
  // up here (above the effects) so effect dependency arrays can reference it
  // without a temporal-dead-zone error.
  const showOriginal = orig.status === "ready" && willRenderOriginal;
  const isMedia = origKind === "audio" || origKind === "video";
  const showChunks = !showOriginal || isMedia;
  const rawUrl = doc ? api.rawDocumentUrl(doc.documentId) : "";

  const open = !!doc;

  // --- Drag-to-resize panel width (desktop) ---
  // Persisted across sessions in localStorage; clamped to a sensible range so the
  // panel can't get uselessly thin or swallow the whole screen.
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    if (typeof window === "undefined") return READER_DEFAULT_W;
    const saved = Number(window.localStorage.getItem(READER_WIDTH_KEY));
    return Number.isFinite(saved) && saved >= READER_MIN_W ? saved : READER_DEFAULT_W;
  });
  const [isResizing, setIsResizing] = useState(false);

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    setIsResizing(true);
  };
  const resetWidth = () => setPanelWidth(READER_DEFAULT_W);

  // While dragging: track the pointer (panel is right-anchored, so width is the
  // distance from the pointer to the right edge), lock selection/cursor, and
  // persist the final width when the drag ends.
  useEffect(() => {
    if (!isResizing) return;
    const onMove = (e: PointerEvent) => {
      const maxW = Math.round(window.innerWidth * READER_MAX_W_FRAC);
      const next = Math.min(maxW, Math.max(READER_MIN_W, window.innerWidth - e.clientX));
      setPanelWidth(next);
    };
    const onUp = () => setIsResizing(false);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [isResizing]);

  // Persist the chosen width after a drag completes (not on every move).
  useEffect(() => {
    if (isResizing) return;
    try {
      window.localStorage.setItem(READER_WIDTH_KEY, String(panelWidth));
    } catch {
      /* ignore */
    }
  }, [isResizing]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // Load the retained original per type. image/audio/video render straight from
  // the /raw URL (existence comes from the element's load/error events); pdf is
  // fetched as a blob for the viewer; docx is converted to HTML via mammoth.
  // textlike files — and citation opens of pdf/docx — keep the indexed-text view
  // and only probe /raw to decide whether to show the download button.
  useEffect(() => {
    if (!doc) return;
    const id = doc.documentId;
    const url = api.rawDocumentUrl(id);
    let cancelled = false;

    if (pdfUrlRef.current) {
      URL.revokeObjectURL(pdfUrlRef.current);
      pdfUrlRef.current = null;
    }
    setHasOriginal(false);

    if (origKind === "image" || origKind === "audio" || origKind === "video") {
      setOrig({ status: "ready" }); // element renders; onLoad/onError decides fate
      return () => {
        cancelled = true;
      };
    }

    if (willRenderOriginal && origKind === "pdf") {
      setOrig({ status: "loading" });
      // Plain GET — a Range header trips a CORS preflight the API doesn't allow.
      // We only need existence, so cancel the body immediately; the <iframe>
      // then loads /raw directly and the browser renders it inline.
      api.apiFetch(url)
        .then((r) => {
          try {
            r.body?.cancel();
          } catch {
            /* ignore */
          }
          if (cancelled) return;
          if (r.ok) {
            setOrig({ status: "ready" });
            setHasOriginal(true);
          } else {
            setOrig({ status: "none", reason: "no-original" });
          }
        })
        .catch(() => {
          if (!cancelled) setOrig({ status: "none", reason: "render-failed" });
        });
      return () => {
        cancelled = true;
      };
    }

    if (willRenderOriginal && origKind === "docx") {
      setOrig({ status: "loading" });
      api.apiFetch(url)
        .then(async (r) => {
          if (!r.ok) {
            if (!cancelled) setOrig({ status: "none", reason: "no-original" });
            return;
          }
          const buf = await r.arrayBuffer();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const mammoth: any = await import("mammoth");
          const convert = mammoth.convertToHtml || mammoth.default?.convertToHtml;
          const result = await convert({ arrayBuffer: buf });
          if (cancelled) return;
          if (!result?.value || !String(result.value).trim()) {
            setOrig({ status: "none", reason: "render-failed" });
            return;
          }
          const docxHtml = await safeHtml(String(result.value));
          if (cancelled) return;
          setOrig({ status: "ready", docxHtml });
          setHasOriginal(true);
        })
        .catch(() => {
          if (!cancelled) setOrig({ status: "none", reason: "render-failed" });
        });
      return () => {
        cancelled = true;
      };
    }

    if (willRenderOriginal && origKind === "markdown") {
      setOrig({ status: "loading" });
      api.apiFetch(url)
        .then(async (r) => {
          if (!r.ok) {
            if (!cancelled) setOrig({ status: "none", reason: "no-original" });
            return;
          }
          const text = await r.text();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const mod: any = await import("marked");
          const marked = mod.marked || mod.default || mod;
          const docxHtml = await safeHtml(String(await marked.parse(text)));
          if (cancelled) return;
          setOrig({ status: "ready", docxHtml });
          setHasOriginal(true);
        })
        .catch(() => {
          if (!cancelled) setOrig({ status: "none", reason: "render-failed" });
        });
      return () => {
        cancelled = true;
      };
    }

    if (willRenderOriginal && origKind === "csv") {
      setOrig({ status: "loading" });
      api.apiFetch(url)
        .then(async (r) => {
          if (!r.ok) {
            if (!cancelled) setOrig({ status: "none", reason: "no-original" });
            return;
          }
          const text = await r.text();
          if (cancelled) return;
          setOrig({ status: "ready", csvRows: parseCSV(text) });
          setHasOriginal(true);
        })
        .catch(() => {
          if (!cancelled) setOrig({ status: "none", reason: "render-failed" });
        });
      return () => {
        cancelled = true;
      };
    }

    if (willRenderOriginal && origKind === "xlsx") {
      setOrig({ status: "loading" });
      api.apiFetch(url)
        .then(async (r) => {
          if (!r.ok) {
            if (!cancelled) setOrig({ status: "none", reason: "no-original" });
            return;
          }
          const buf = await r.arrayBuffer();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const mod: any = await import("xlsx");
          // SheetJS is CJS; under Vite the API may sit on the namespace or on .default.
          const XLSX = mod && typeof mod.read === "function" ? mod : mod?.default ?? mod;
          if (!XLSX || typeof XLSX.read !== "function") {
            throw new Error("xlsx library did not load (try: npm install xlsx)");
          }
          const wb = XLSX.read(buf, { type: "array" });
          const sheets = (wb.SheetNames as string[]).map((name) => ({
            name,
            rows: XLSX.utils.sheet_to_json(wb.Sheets[name], {
              header: 1,
              defval: "",
              blankrows: false,
            }) as unknown[][],
          }));
          if (cancelled) return;
          if (!sheets.length) {
            setOrig({ status: "none", reason: "render-failed", detail: "no sheets found" });
            return;
          }
          setOrig({ status: "ready", xlsxSheets: sheets });
          setHasOriginal(true);
        })
        .catch((e) => {
          if (!cancelled)
            setOrig({
              status: "none",
              reason: "render-failed",
              detail: e instanceof Error ? e.message : String(e),
            });
        });
      return () => {
        cancelled = true;
      };
    }

    // textlike, or a citation open of pdf/docx → indexed-text view; check whether
    // an original exists to decide the download button (plain GET, body cancelled).
    setOrig({ status: "none" });
    api.apiFetch(url)
      .then((r) => {
        try {
          r.body?.cancel();
        } catch {
          /* ignore */
        }
        if (!cancelled) setHasOriginal(r.ok);
      })
      .catch(() => {
        if (!cancelled) setHasOriginal(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.documentId, origKind, willRenderOriginal, reloadKey]);

  // Revoke the pdf blob URL when the reader unmounts.
  useEffect(
    () => () => {
      if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
    },
    [],
  );

  // On a citation open of a rendered .docx, highlight the cited paragraph(s) in
  // place and scroll to the first. Matches by normalized-text containment (the
  // cited chunk spans one or more rendered blocks), tolerating whitespace and
  // markup differences between the extractor and mammoth. No match → the doc
  // still shows, just without an in-place mark.
  useEffect(() => {
    if ((origKind !== "docx" && origKind !== "markdown") || !showOriginal) return;
    const container = docxRef.current;
    if (!container) return;
    container.querySelectorAll(".mv-cited-block").forEach((el) => el.classList.remove("mv-cited-block"));
    const tgts = (doc?.targets ?? [])
      .map((t) => norm(t.replace(/…+/g, " ")))
      .filter((t) => t.length >= 12);
    if (!tgts.length) return;
    const blocks = Array.from(
      container.querySelectorAll("p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote"),
    );
    let first: Element | null = null;
    for (const b of blocks) {
      const bt = norm(b.textContent || "");
      if (bt.length < 12) continue;
      if (tgts.some((t) => t.includes(bt) || bt.includes(t))) {
        b.classList.add("mv-cited-block");
        if (!first) first = b;
      }
    }
    if (first) {
      const el = first;
      window.setTimeout(() => el.scrollIntoView({ block: "center", behavior: "auto" }), 60);
    }
  }, [origKind, showOriginal, orig.docxHtml, doc?.documentId]);

  // Reset the active cited passage when the opened document changes.
  useEffect(() => {
    setActiveTarget(0);
    setActiveSheet(0);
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
    <>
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
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-border bg-surface shadow-elegant"
          style={{ width: panelWidth, maxWidth: "100vw" }}
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", stiffness: 360, damping: 38 }}
          role="dialog"
          aria-modal="true"
          aria-label={`Document: ${doc?.filename ?? ""}`}
        >
          {/* Drag-to-resize handle (desktop only). Straddles the left edge; drag to
              resize, double-click to reset to the default width. */}
          <div
            onPointerDown={startResize}
            onDoubleClick={resetWidth}
            className="group absolute inset-y-0 left-0 z-20 hidden w-2 -translate-x-1/2 cursor-col-resize touch-none sm:block"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize document panel"
            title="Drag to resize · double-click to reset"
          >
            <div
              className={cn(
                "absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors",
                isResizing ? "bg-primary" : "bg-transparent group-hover:bg-primary/60",
              )}
            />
          </div>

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
              {hasOriginal && doc && (
                <a
                  href={api.rawDocumentUrl(doc.documentId, true)}
                  download={doc.filename}
                  title="Download original file"
                  aria-label="Download original file"
                  className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Download className="h-4 w-4" />
                </a>
              )}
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
                  : matchedIdxs.length > 0
                  ? `${matchedIdxs.length} cited passage${matchedIdxs.length === 1 ? "" : "s"}`
                  : ""}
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
            {showChunks && chunks.length > 0 && (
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
            {/* Original still loading (pdf fetch / docx conversion) */}
            {orig.status === "loading" && (
              <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading document…
              </div>
            )}

            {/* Rendered original — the real file */}
            {showOriginal && origKind === "image" && (
              <img
                src={rawUrl}
                alt={doc?.filename ?? ""}
                onLoad={() => setHasOriginal(true)}
                onError={() => setOrig({ status: "none", reason: "no-original" })}
                className="mx-auto max-w-full rounded-md"
              />
            )}

            {showOriginal && origKind === "pdf" && hasCitation && (doc?.targets?.length ?? 0) > 0 && (
              <div className="mb-3 rounded-md border-l-2 border-source-foreground bg-source/50 px-3 py-2 text-[12px] leading-relaxed text-foreground/90">
                <div className="mb-0.5 text-[10px] font-medium uppercase tracking-wide text-source-foreground">
                  Cited passage
                </div>
                {(doc?.targets ?? []).slice(0, 2).map((t, i) => (
                  <p key={i} className={i > 0 ? "mt-1.5" : ""}>
                    “{t.length > 220 ? `${t.slice(0, 220).trim()}…` : t}”
                  </p>
                ))}
              </div>
            )}

            {showOriginal && origKind === "pdf" && (
              <iframe
                src={rawUrl}
                title={doc?.filename ?? "PDF"}
                className="min-h-[calc(100vh-12rem)] w-full rounded-md border border-border bg-white"
              />
            )}

            {showOriginal && (origKind === "docx" || origKind === "markdown") && (
              <>
                <style>{DOCX_CSS}</style>
                <div
                  ref={docxRef}
                  className="docx-render"
                  dangerouslySetInnerHTML={{ __html: orig.docxHtml ?? "" }}
                />
              </>
            )}

            {showOriginal && origKind === "csv" && orig.csvRows && orig.csvRows.length > 0 && (
              <div className="overflow-x-auto text-[13px]">
                <style>{`.mv-csv{border-collapse:collapse;width:100%}.mv-csv th,.mv-csv td{border:1px solid var(--border);padding:5px 9px;text-align:left;vertical-align:top;white-space:nowrap}.mv-csv th{background:var(--surface);font-weight:600;position:sticky;top:0}.mv-csv tr:nth-child(even) td{background:color-mix(in srgb,var(--surface) 50%,transparent)}`}</style>
                <table className="mv-csv">
                  <thead>
                    <tr>
                      {(orig.csvRows[0] ?? []).map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {orig.csvRows.slice(1).map((r, ri) => (
                      <tr key={ri}>
                        {r.map((c, ci) => (
                          <td key={ci}>{c}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {showOriginal && origKind === "xlsx" && orig.xlsxSheets && orig.xlsxSheets.length > 0 && (() => {
              const sheets = orig.xlsxSheets!;
              const idx = Math.min(activeSheet, sheets.length - 1);
              const rows = sheets[idx]?.rows ?? [];
              const header = (rows[0] ?? []) as unknown[];
              const body = rows.slice(1, 1 + XLSX_MAX_ROWS);
              const extra = rows.length - 1 - body.length;
              return (
                <div>
                  <style>{MV_TABLE_CSS}</style>
                  {sheets.length > 1 && (
                    <div className="mb-2 flex flex-wrap gap-1">
                      {sheets.map((s, i) => (
                        <button
                          key={`${s.name}-${i}`}
                          type="button"
                          onClick={() => setActiveSheet(i)}
                          className={cn(
                            "rounded-md border px-2.5 py-1 text-[12px] transition-colors",
                            i === idx
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          {s.name || `Sheet ${i + 1}`}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="overflow-x-auto text-[13px]">
                    <table className="mv-csv">
                      <thead>
                        <tr>
                          {header.map((h, i) => (
                            <th key={i}>{h == null ? "" : String(h)}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {body.map((r, ri) => (
                          <tr key={ri}>
                            {((r ?? []) as unknown[]).map((c, ci) => (
                              <td key={ci}>{c == null ? "" : String(c)}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {extra > 0 && (
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      Showing the first {XLSX_MAX_ROWS.toLocaleString()} of{" "}
                      {(rows.length - 1).toLocaleString()} rows on this sheet. Download the file for
                      everything.
                    </p>
                  )}
                </div>
              );
            })()}

            {showOriginal && origKind === "audio" && (
              <audio
                controls
                src={rawUrl}
                onLoadedMetadata={() => setHasOriginal(true)}
                onError={() => setOrig({ status: "none" })}
                className="w-full"
              />
            )}

            {showOriginal && origKind === "video" && (
              <video
                controls
                src={rawUrl}
                onLoadedMetadata={() => setHasOriginal(true)}
                onError={() => setOrig({ status: "none" })}
                className="w-full rounded-md"
              />
            )}

            {/* Transcript heading above the indexed text for media */}
            {showOriginal && isMedia && chunks.length > 0 && (
              <div className="mb-2 mt-5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Transcript
              </div>
            )}

            {/* Indexed-text (chunk) view — fallback, and the transcript for media */}
            {showChunks && (
              <>
                {willRenderOriginal && orig.status === "none" && orig.reason && !isMedia && (
                  <div className="mb-3 rounded-md border-l-2 border-caution px-3 py-2 text-[11px] leading-relaxed text-caution-foreground">
                    {orig.reason === "no-original"
                      ? "Showing extracted text — this file's original wasn't kept (it predates original retention, or was added a way that didn't keep it). Re-upload it to the Vault to see the formatted version."
                      : `Showing extracted text — the original file couldn't be loaded or rendered.${orig.detail ? ` (${orig.detail})` : ""}`}
                  </div>
                )}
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

                {!loading && !error && chunks.length === 0 && !isMedia && (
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
              </>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
    {/* Transparent overlay during resize: keeps pointer events flowing to the
        window even over the PDF <iframe>, which would otherwise swallow them. */}
    {isResizing && <div className="fixed inset-0 z-[60] cursor-col-resize" />}
    </>
  );
}
