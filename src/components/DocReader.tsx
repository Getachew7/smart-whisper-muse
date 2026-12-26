import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, BookOpen, Loader2, AlertCircle, ChevronUp, ChevronDown, Search, Download } from "lucide-react";
import * as api from "@/lib/api/mindvault";
import { safeHtml } from "@/lib/safe-html";
import { readSheets, type SheetView } from "@/lib/sheet-view";
import { buildHighlightRegex, HighlightedText } from "@/lib/highlight";
import { findPassages, prepare, type Passage, type Target } from "@/lib/cite";
import { MARK_CSS, markPassages, scrollToRange, type Marks } from "@/lib/mark-passages";
import { PdfPages } from "@/components/PdfPages";
import { cn } from "@/lib/utils";

export interface OpenDoc {
  documentId: string;
  filename: string;
  /** Text quoted from the document: marked, and scrolled to. */
  targets?: string[];
  /** What the answer says about it, to find the closest passage when nothing is quoted. */
  about?: string[];
  /** The user's question, for term highlighting. */
  query?: string;
}

// The line MindVault puts above each page of a scanned PDF; not part of the document.
const PAGE_LINE = /^\[Page (\d+)(, read from a picture)?[^\]]*\]$/;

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
  ".mv-csv{border-collapse:collapse;width:100%}.mv-csv th,.mv-csv td{border:1px solid var(--border);padding:5px 9px;text-align:left;vertical-align:top;white-space:nowrap}.mv-csv th{background:var(--surface);font-weight:600;position:sticky;top:0}.mv-csv tr:nth-child(even) td{background:color-mix(in srgb,var(--surface) 50%,transparent)}" +
  // Sheet cells: as wide as their text up to a limit, then wrap, so one long sentence can't push
  // the other columns off the screen. A merged cell uses the width of the columns it covers.
  ".mv-sheet th,.mv-sheet td{white-space:pre-line}.mv-sheet th{position:static}.mv-sheet .mv-cell{width:max-content;max-width:20rem;overflow-wrap:anywhere}";

/** Seconds as 1:05 or 1:02:05. */
function clock(seconds: number): string {
  const s = Math.floor(seconds);
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

/** The kept original's bytes, or null if none was kept. */
async function viewFile(documentId: string): Promise<ArrayBuffer | null> {
  let r: Response;
  try {
    r = await api.apiFetch(`${api.rawDocumentUrl(documentId)}?view=1`);
  } catch {
    throw new Error("The browser could not get it from MindVault. A download manager or another browser extension may be blocking it.");
  }
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`MindVault answered with error ${r.status}`);
  return r.arrayBuffer();
}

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
  // Cited passages in the view on screen, and the one scrolled to.
  const [cited, setCited] = useState<{ count: number; approx: boolean } | null>(null);
  const [activeTarget, setActiveTarget] = useState(0);
  const marks = useRef<Marks | null>(null);
  const [find, setFind] = useState("");
  const [activeMatch, setActiveMatch] = useState(0); // global find-match index
  const cache = useRef<Map<string, api.DocText>>(new Map());
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeMatchRef = useRef<HTMLElement | null>(null);

  // --- Original-file rendering (docx/pdf/image/audio/video/markdown/csv) ---
  const [orig, setOrig] = useState<{
    status: "loading" | "ready" | "none";
    pdfUrl?: string;
    docxHtml?: string; // from mammoth (.docx) or marked (.md), always through safeHtml
    csvRows?: string[][];
    xlsxSheets?: SheetView[];
    reason?: "no-original" | "render-failed";
    detail?: string; // error detail shown in the fallback note when render fails
  }>({ status: "loading" });
  const [hasOriginal, setHasOriginal] = useState(false);
  const [activeSheet, setActiveSheet] = useState(0); // selected xlsx sheet
  const pdfUrlRef = useRef<string | null>(null);
  // A PDF opened at a citation is drawn page by page; the browser's viewer can't be marked.
  const [pdfView, setPdfView] = useState<"finding" | "marked" | "plain">("finding");
  const origKind = useMemo<OrigKind>(
    () => (doc ? origKindFromName(doc.filename) : "textlike"),
    [doc?.filename],
  );
  const target = useMemo<Target>(
    () => ({ targets: doc?.targets ?? [], about: doc?.about ?? [] }),
    [doc],
  );
  const hasCitation = target.targets.length + target.about.length > 0;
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
  // The same object each time: with a new one React writes the document again, losing the marks.
  const docxBody = useMemo(() => ({ __html: orig.docxHtml ?? "" }), [orig.docxHtml]);
  const showOriginal = orig.status === "ready" && willRenderOriginal;
  const isMedia = origKind === "audio" || origKind === "video";
  // Text read from a picture can't be marked in the picture, so a citation shows it below.
  const showChunks = !showOriginal || isMedia || (origKind === "image" && hasCitation);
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
    const failed = (e: unknown) => {
      if (!cancelled)
        setOrig({ status: "none", reason: "render-failed", detail: e instanceof Error ? e.message : String(e) });
    };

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
      viewFile(id)
        .then((buf) => {
          if (cancelled) return;
          if (!buf) return setOrig({ status: "none", reason: "no-original" });
          const pdfUrl = URL.createObjectURL(new Blob([buf], { type: "application/pdf" }));
          pdfUrlRef.current = pdfUrl;
          setOrig({ status: "ready", pdfUrl });
          setHasOriginal(true);
        })
        .catch(failed);
      return () => {
        cancelled = true;
      };
    }

    if (willRenderOriginal && origKind === "docx") {
      setOrig({ status: "loading" });
      viewFile(id)
        .then(async (buf) => {
          if (!buf) {
            if (!cancelled) setOrig({ status: "none", reason: "no-original" });
            return;
          }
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
        .catch(failed);
      return () => {
        cancelled = true;
      };
    }

    if (willRenderOriginal && origKind === "markdown") {
      setOrig({ status: "loading" });
      viewFile(id)
        .then(async (buf) => {
          if (!buf) {
            if (!cancelled) setOrig({ status: "none", reason: "no-original" });
            return;
          }
          const text = new TextDecoder().decode(buf);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const mod: any = await import("marked");
          const marked = mod.marked || mod.default || mod;
          const docxHtml = await safeHtml(String(await marked.parse(text)));
          if (cancelled) return;
          setOrig({ status: "ready", docxHtml });
          setHasOriginal(true);
        })
        .catch(failed);
      return () => {
        cancelled = true;
      };
    }

    if (willRenderOriginal && origKind === "csv") {
      setOrig({ status: "loading" });
      viewFile(id)
        .then(async (buf) => {
          if (!buf) {
            if (!cancelled) setOrig({ status: "none", reason: "no-original" });
            return;
          }
          const text = new TextDecoder().decode(buf);
          if (cancelled) return;
          setOrig({ status: "ready", csvRows: parseCSV(text) });
          setHasOriginal(true);
        })
        .catch(failed);
      return () => {
        cancelled = true;
      };
    }

    if (willRenderOriginal && origKind === "xlsx") {
      setOrig({ status: "loading" });
      viewFile(id)
        .then(async (buf) => {
          if (!buf) {
            if (!cancelled) setOrig({ status: "none", reason: "no-original" });
            return;
          }
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const mod: any = await import("xlsx");
          // SheetJS is CJS; under Vite the API may sit on the namespace or on .default.
          const XLSX = mod && typeof mod.read === "function" ? mod : mod?.default ?? mod;
          if (!XLSX || typeof XLSX.read !== "function") {
            throw new Error("xlsx library did not load (try: npm install xlsx)");
          }
          const sheets = readSheets(XLSX, buf);
          if (cancelled) return;
          if (!sheets.length) {
            setOrig({ status: "none", reason: "render-failed", detail: "no sheets found" });
            return;
          }
          setOrig({ status: "ready", xlsxSheets: sheets });
          setHasOriginal(true);
        })
        .catch(failed);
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

  // Which sheets of a workbook hold the cited passages, best first, and the rows to show: only
  // XLSX_MAX_ROWS are drawn, so in a longer sheet the window moves to the passage.
  const sheetHits = useMemo(() => {
    const hits = new Map<number, Passage[]>();
    if (!orig.xlsxSheets || !hasCitation) return hits;
    orig.xlsxSheets.forEach((s, i) => {
      const found = findPassages(prepare(s.rows.map((r) => r.map((c) => c.text).join(" "))), target);
      if (found.length) hits.set(i, found);
    });
    const best = (ps: Passage[]) => Math.max(...ps.map((p) => p.score));
    const literal = [...hits].filter(([, ps]) => best(ps) === 1);
    const keep = literal.length ? literal : [...hits].sort((a, b) => best(b[1]) - best(a[1])).slice(0, 1);
    const count = (ps: Passage[]) => ps.filter((p) => !p.approx).length;
    return new Map(keep.sort((a, b) => count(b[1]) - count(a[1])));
  }, [orig.xlsxSheets, target, hasCitation]);
  const firstHit = (i: number) => sheetHits.get(i)?.[0]?.units[0] ?? 0;
  const rowsFrom = (i: number) =>
    firstHit(i) >= XLSX_MAX_ROWS ? firstHit(i) - Math.floor(XLSX_MAX_ROWS / 2) : 0;

  useEffect(() => {
    setActiveSheet([...sheetHits.keys()][0] ?? 0);
  }, [sheetHits]);

  // Each opening starts afresh, also when the same document is opened at another passage.
  useEffect(() => {
    setActiveTarget(0);
    setCited(null);
    setPdfView(hasCitation ? "finding" : "plain");
    setFind("");
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const chunks = data?.chunks ?? [];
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

  // Text the AI read from a picture (a scanned page) can't be marked in the PDF. The passage is
  // looked up in that text, and the PDF opens at its page. See app/scans.py for the page lines.
  const scan = useMemo(() => {
    if (origKind !== "pdf" || !hasCitation) return null;
    const lines = displayTexts.join("\n").split("\n");
    if (!lines.some((l) => /^\[Page \d+, read from a picture\]$/.test(l.trim()))) return null;
    const found = findPassages(prepare(lines.map((l) => (PAGE_LINE.test(l.trim()) ? "" : l))), target).map((p) => {
      let i = p.units[0];
      while (i >= 0 && !PAGE_LINE.test(lines[i].trim())) i--;
      const m = i < 0 ? null : PAGE_LINE.exec(lines[i].trim());
      return { page: m?.[2] ? Number(m[1]) : 0, text: p.units.slice(0, 4).map((u) => lines[u].trim()).join("\n") };
    });
    const first = found.find((f) => f.page);
    if (!first) return null;
    return { page: first.page, texts: [...new Set(found.filter((f) => f.page === first.page).map((f) => f.text))].slice(0, 3) };
  }, [displayTexts, origKind, hasCitation, target]);
  useEffect(() => {
    if (scan) setPdfView("plain");
  }, [scan, doc]);

  // When each line of a transcript is said: times[chunk][line], in seconds. The lines come in
  // order, so one that is said twice gets its own time.
  const times = useMemo(() => {
    const timings = data?.timings ?? [];
    let at = 0;
    return displayTexts.map((text) =>
      text.split("\n").map((line) => {
        const said = line.trim();
        if (!said) return null;
        for (let i = at; i < timings.length; i++) {
          if (said.startsWith(timings[i][1].trim())) {
            at = i + 1;
            return timings[i][0];
          }
        }
        return null;
      }),
    );
  }, [data, displayTexts]);
  const player = useRef<HTMLMediaElement | null>(null);
  const [startsAt, setStartsAt] = useState<number | null>(null);
  /** Move the player to a moment. Before its length is known, onLoadedMetadata does it. */
  const seek = (seconds: number | null, play = false) => {
    setStartsAt(seconds);
    const p = player.current;
    if (seconds === null || !p) return;
    if (p.readyState >= 1) p.currentTime = seconds;
    if (play) void p.play().catch(() => {});
  };
  const seekTo = (range: Range | undefined) => {
    const said = range?.startContainer.parentElement?.closest<HTMLElement>("[data-time]")?.dataset.time;
    seek(said ? Number(said) : null);
  };
  const [fullPicture, setFullPicture] = useState(false);
  useEffect(() => {
    setStartsAt(null);
    setFullPicture(false);
  }, [doc]);
  const onPlayerReady = () => {
    setHasOriginal(true);
    if (startsAt !== null && player.current) player.current.currentTime = startsAt;
  };
  const onPlayerFailed = () => setOrig({ status: "none", reason: "no-original" });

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

  // What is on screen is complete: the original, or the extracted text if there is none.
  const settled = showOriginal
    ? (origKind !== "pdf" || pdfView !== "finding") && (!showChunks || !!data)
    : orig.status === "none" && !!data;

  // Mark the cited passages in whatever is shown, and go to the first.
  useEffect(() => {
    marks.current?.clear();
    marks.current = null;
    if (!open || !settled || !hasCitation || find.trim()) return;
    if (showOriginal && origKind === "pdf" && pdfView === "plain") return setCited({ count: 0, approx: false });
    if (showOriginal && origKind === "xlsx" && sheetHits.size && !sheetHits.has(activeSheet)) return;
    const timer = window.setTimeout(() => {
      const root = scrollRef.current;
      if (!root) return;
      const inPdf = showOriginal && origKind === "pdf";
      const m = markPassages(root, target, (el) => {
        if (!inPdf) return el.closest("[data-line], tr, p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, dt, dd");
        const span = el.closest<HTMLElement>(".textLayer > span, .textLayer > .markedContent span");
        return span && `${[...root.querySelectorAll(".mv-pdf-page")].indexOf(span.closest(".mv-pdf-page")!)}:${span.style.top}`;
      });
      marks.current = m;
      setCited({ count: m.ranges.length, approx: m.approx });
      setActiveTarget(0);
      if (m.ranges[0]) {
        m.setActive(0);
        scrollToRange(root, m.ranges[0]);
        if (isMedia) seekTo(m.ranges[0]);
      }
    }, 80);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, settled, target, showOriginal, showChunks, data, orig, activeSheet, sheetHits, pdfView, find.trim() === ""]);

  useEffect(() => () => marks.current?.clear(), []);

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

  const go = (delta: number) => {
    const m = marks.current;
    if (!m?.ranges.length || !scrollRef.current) return;
    const next = (activeTarget + delta + m.ranges.length) % m.ranges.length;
    setActiveTarget(next);
    m.setActive(next);
    scrollToRange(scrollRef.current, m.ranges[next]);
    if (isMedia) seekTo(m.ranges[next]);
  };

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
                  : scan
                  ? `Page ${scan.page}, which the AI read from a picture`
                  : cited?.count
                  ? cited.approx
                    ? "Closest match to the answer’s wording"
                    : `${cited.count} cited passage${cited.count === 1 ? "" : "s"}`
                  : cited
                  ? "The cited passage could not be pinpointed in this file"
                  : ""}
              </p>
              {!!cited?.count && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-source-foreground">
                    {cited.approx ? "Match" : "Cited"} {activeTarget + 1} / {cited.count}
                  </span>
                  {cited.count > 1 && (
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
            <style>{MARK_CSS}</style>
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
                // Opened from a citation: small enough to see the cited text below it too.
                onClick={() => hasCitation && setFullPicture((v) => !v)}
                title={hasCitation ? (fullPicture ? "Show smaller" : "Show full size") : undefined}
                className={cn(
                  "mx-auto max-w-full rounded-md",
                  hasCitation && (fullPicture ? "cursor-zoom-out" : "max-h-[45vh] cursor-zoom-in"),
                )}
              />
            )}

            {showOriginal && origKind === "pdf" && hasCitation && pdfView !== "plain" && (data || error) && !scan && orig.pdfUrl && (
              <>
                {pdfView === "marked" && (
                  <button
                    type="button"
                    onClick={() => setPdfView("plain")}
                    className="mb-3 text-[11px] text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground"
                  >
                    Open in the PDF viewer (zoom, print)
                  </button>
                )}
                <PdfPages
                  url={orig.pdfUrl ?? ""}
                  target={target}
                  onReady={(found) => setPdfView(found ? "marked" : "plain")}
                />
              </>
            )}

            {showOriginal && origKind === "pdf" && pdfView === "plain" && (scan || target.targets.length > 0) && (
              <div className="mb-3 rounded-md border-l-2 border-source-foreground bg-source/50 px-3 py-2 text-[12px] leading-relaxed text-foreground/90">
                <div className="mb-0.5 text-[10px] font-medium uppercase tracking-wide text-source-foreground">
                  {scan ? `What the AI read on page ${scan.page}` : "Cited passage"}
                </div>
                {(scan ? scan.texts : target.targets.slice(0, 2)).map((t, i) => (
                  <p key={i} className={cn("whitespace-pre-line", i > 0 && "mt-1.5")}>
                    “{t.length > 220 ? `${t.slice(0, 220).trim()}…` : t}”
                  </p>
                ))}
              </div>
            )}

            {showOriginal && origKind === "pdf" && pdfView === "plain" && (
              <iframe
                key={scan?.page ?? 0}
                src={`${orig.pdfUrl}#navpanes=0&view=FitH${scan ? `&page=${scan.page}` : ""}`}
                title={doc?.filename ?? "PDF"}
                className="min-h-[calc(100vh-12rem)] w-full rounded-md border border-border bg-white"
              />
            )}

            {showOriginal && (origKind === "docx" || origKind === "markdown") && (
              <>
                <style>{DOCX_CSS}</style>
                <div
                  className="docx-render"
                  dangerouslySetInnerHTML={docxBody}
                />
              </>
            )}

            {showOriginal && origKind === "csv" && orig.csvRows && orig.csvRows.length > 0 && (
              <div data-wide className="overflow-x-auto text-[13px]">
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
              const from = rowsFrom(idx);
              const shown = rows.slice(from, from + XLSX_MAX_ROWS);
              const extra = rows.length - shown.length;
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
                          {sheetHits.has(i) && (
                            <span title="Has a cited passage" className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[rgb(234,179,8)] align-middle" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                  <div data-wide className="overflow-x-auto text-[13px]">
                    <table className="mv-csv mv-sheet">
                      <tbody>
                        {shown.map((r, ri) => (
                          <tr key={ri}>
                            {r.map((c, ci) => {
                              const Tag = from + ri === 0 ? "th" : "td";
                              return (
                                <Tag key={ci} colSpan={c.colSpan} rowSpan={c.rowSpan}>
                                  {c.colSpan > 1 ? c.text : <div className="mv-cell">{c.text}</div>}
                                </Tag>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {extra > 0 && (
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      Showing {from ? `rows ${(from + 1).toLocaleString()} to ${(from + shown.length).toLocaleString()}` : `the first ${XLSX_MAX_ROWS.toLocaleString()}`} of{" "}
                      {rows.length.toLocaleString()} rows on this sheet. Download the file for
                      everything.
                    </p>
                  )}
                </div>
              );
            })()}

            {showOriginal && isMedia && (
              <div data-pinned className="sticky -top-4 z-10 -mx-5 bg-surface px-5 pb-3 pt-4">
                {origKind === "audio" ? (
                  <audio
                    ref={(el) => { player.current = el; }}
                    controls
                    preload="metadata"
                    src={rawUrl}
                    onLoadedMetadata={onPlayerReady}
                    onError={onPlayerFailed}
                    className="w-full"
                  />
                ) : (
                  <video
                    ref={(el) => { player.current = el; }}
                    controls
                    preload="metadata"
                    src={rawUrl}
                    onLoadedMetadata={onPlayerReady}
                    onError={onPlayerFailed}
                    className="max-h-[38vh] w-full rounded-md bg-black"
                  />
                )}
                {startsAt !== null && (
                  <p className="mt-1.5 text-[11px] text-muted-foreground">Press play to hear it from {clock(startsAt)}.</p>
                )}
              </div>
            )}

            {/* Transcript heading above the indexed text for media */}
            {showOriginal && showChunks && chunks.length > 0 && (
              <div className="mb-2 mt-5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {isMedia ? "Transcript" : "Text in this picture"}
              </div>
            )}

            {/* Indexed-text (chunk) view — fallback, and the transcript for media */}
            {showChunks && (
              <>
                {willRenderOriginal && orig.status === "none" && orig.reason && (
                  <div className="mb-3 rounded-md border-l-2 border-caution px-3 py-2 text-[11px] leading-relaxed text-caution-foreground">
                    {isMedia
                      ? "This recording can't be played here: MindVault did not keep it, or the browser can't play this kind of file. Below is what was said in it."
                      : orig.reason === "no-original"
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
                    {chunks.map((c, i) => {
                      let match = findStartIndex(i);
                      return (
                        <div
                          key={c.chunkIndex}
                          className="break-words px-3 py-2 text-[13.5px] leading-[1.7] text-foreground/90"
                        >
                          {(displayTexts[i] ?? c.text).split("\n").map((line, k) => {
                            const startIndex = match;
                            const time = times[i]?.[k] ?? null;
                            if (findTerm) match += line.toLowerCase().split(findTerm.toLowerCase()).length - 1;
                            return (
                              <div key={k} data-line data-time={time ?? undefined} data-no-cite={PAGE_LINE.test(line.trim()) || undefined} className={cn("min-h-[1.7em] whitespace-pre-wrap", time !== null && "mb-2")}>
                                {time !== null && (
                                  <button
                                    type="button"
                                    data-no-cite
                                    disabled={!showOriginal}
                                    onClick={() => seek(time, true)}
                                    title={showOriginal ? "Play from here" : undefined}
                                    className="mr-2 rounded font-mono text-[11px] text-muted-foreground enabled:hover:text-primary enabled:hover:underline"
                                  >
                                    {clock(time)}
                                  </button>
                                )}
                                {findTerm ? (
                                  <FindMarkedText
                                    text={line}
                                    term={findTerm}
                                    startIndex={startIndex}
                                    activeIndex={activeMatch}
                                    activeRef={activeMatchRef}
                                  />
                                ) : (
                                  <HighlightedText text={line} re={hasCitation && cited?.count !== 0 ? null : highlight} />
                                )}
                              </div>
                            );
                          })}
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
