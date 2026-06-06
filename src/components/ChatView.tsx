import { useEffect, useRef, useState, FormEvent } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown, Send, Paperclip, Cpu, Sparkles, FileText, FileAudio, FileVideo, FileImage, Square, Copy, Check, RotateCcw, X, Pencil, Telescope, Search, BookOpen, ListTree, Loader2 } from "lucide-react";
import { useMindvault, ChatMessage, FileKind, AgentStep } from "@/context/MindvaultContext";
import * as api from "@/lib/api/mindvault";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Markdown } from "@/components/Markdown";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  "Summarize my last meeting",
  "Review my tax document",
  "What did we decide about the roadmap?",
  "Pull key numbers from Q3 finance report",
];

function sourceIcon(kind: FileKind) {
  if (kind === "audio") return FileAudio;
  if (kind === "video") return FileVideo;
  if (kind === "image") return FileImage;
  return FileText;
}

function formatTime(ms?: number): string {
  if (!ms) return "";
  try {
    return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function MessageBlock({
  msg, index, isLast, isLastUser, onRegenerate, onEdit, isStreaming,
}: {
  msg: ChatMessage;
  index: number;
  isLast?: boolean;
  isLastUser?: boolean;
  onRegenerate?: () => void;
  onEdit?: (index: number, newText: string) => void;
  isStreaming?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(msg.content);

  if (msg.role === "user") {
    if (editing) {
      return (
        <div className="flex justify-end">
          <div className="w-full max-w-[80%]">
            <textarea
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (draft.trim()) { onEdit?.(index, draft.trim()); setEditing(false); }
                } else if (e.key === "Escape") {
                  setDraft(msg.content); setEditing(false);
                }
              }}
              rows={2}
              className="w-full resize-none rounded-2xl bg-input border border-border px-4 py-2.5 text-[15px] outline-none focus:border-foreground/30"
            />
            <div className="flex justify-end gap-2 mt-2">
              <Button
                type="button" variant="ghost" size="sm"
                className="h-8 text-xs"
                onClick={() => { setDraft(msg.content); setEditing(false); }}
              >
                Cancel
              </Button>
              <Button
                type="button" size="sm"
                disabled={!draft.trim()}
                className="h-8 text-xs bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
                onClick={() => { if (draft.trim()) { onEdit?.(index, draft.trim()); setEditing(false); } }}
              >
                Update
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="group flex flex-col items-end"
      >
        {msg.attachments && msg.attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-1.5 justify-end max-w-[80%]">
            {msg.attachments.map((name, i) => (
              <span key={`${name}-${i}`} className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 text-[11.5px] text-muted-foreground">
                <Paperclip className="h-3 w-3 shrink-0" />
                <span className="truncate max-w-[180px]">{name}</span>
              </span>
            ))}
          </div>
        )}
        <div className="max-w-[80%] rounded-2xl rounded-tr-md bg-surface border border-border text-foreground px-4 py-2.5 text-[15px]">
          {msg.content}
        </div>
        {/* timestamp always; edit (last only) + copy reveal on hover */}
        <div className="flex items-center gap-1 mt-1 pr-1 h-5">
          {isLastUser && (
            <button
              type="button"
              onClick={() => { setDraft(msg.content); setEditing(true); }}
              title="Edit"
              disabled={isStreaming}
              className="opacity-0 group-hover:opacity-100 transition-opacity h-6 w-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-surface-hover disabled:opacity-0"
            >
              <Pencil className="h-3 w-3" />
            </button>
          )}
          <CopyButton text={msg.content} className="opacity-0 group-hover:opacity-100 transition-opacity" />
          <span className={cn(
            "ml-1 text-[10.5px] text-muted-foreground/70 tabular-nums transition-opacity",
            isLastUser ? "opacity-100" : "opacity-0 group-hover:opacity-100",
          )}>{formatTime(msg.createdAt)}</span>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="group w-full"
    >
      <div className="min-w-0 space-y-3">
        {(msg.steps && msg.steps.length > 0) || msg.thinking ? (
          <div className={cn(
            "space-y-3 transition-opacity",
            (isLast || msg.streaming) ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
          )}>
            {msg.steps && msg.steps.length > 0 && <AgentTrace steps={msg.steps} live={!!msg.streaming} synthStage={msg.synthStage} />}

            {msg.thinking && (
              <Accordion type="single" collapsible className="w-full">
                <AccordionItem value="thinking" className="border-0 rounded-xl bg-muted/20 px-3">
                  <AccordionTrigger className="text-xs uppercase tracking-[0.16em] text-muted-foreground/80 hover:no-underline py-2.5">
                    <span className="flex items-center gap-2">
                      <Cpu className="h-3.5 w-3.5 text-muted-foreground/60" />
                      Thinking Process
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="pb-3">
                    <pre className="font-mono text-[12px] leading-relaxed text-muted-foreground whitespace-pre-wrap">
{msg.thinking}
                    </pre>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            )}
          </div>
        ) : null}

        {/* While streaming with no answer text yet → Gemini-style three dots */}
        {msg.streaming && !msg.content ? (
          <div className="thinking-dots py-1" aria-label="Thinking">
            <span /><span /><span />
          </div>
        ) : (
          <div>
            <Markdown content={msg.content} />
            {msg.streaming && (
              <span className="thinking-dots ml-1 align-middle inline-flex">
                <span /><span /><span />
              </span>
            )}
          </div>
        )}

        {!msg.streaming && msg.content && (
          <div className={cn(
            "flex items-start justify-between gap-3 pt-1 transition-opacity",
            isLast ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
          )}>
            {/* Actions — bottom-left */}
            <MessageActions
              content={msg.content}
              canRegenerate={!!isLast && !isStreaming}
              onRegenerate={onRegenerate}
            />

            {/* Sources — right side, collapses overflow behind "+N more" */}
            {msg.sources && msg.sources.length > 0 && (
              <SourceList sources={msg.sources} />
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}

/* Source chips: shows a few inline, hides the rest behind a "+N more" toggle. */
function SourceList({ sources }: { sources: { id: string; name: string; kind: FileKind }[] }) {
  const [expanded, setExpanded] = useState(false);
  const MAX_INLINE = 3;
  const overflow = sources.length - MAX_INLINE;
  const visible = expanded ? sources : sources.slice(0, MAX_INLINE);

  return (
    <div className="flex flex-wrap justify-end gap-1.5 min-w-0 max-w-[60%]">
      {visible.map((s) => {
        const Icon = sourceIcon(s.kind);
        return (
          <button
            key={s.id}
            className="group flex items-center gap-1.5 rounded-full border border-border bg-surface hover:bg-surface-hover hover:border-foreground/30 transition-all px-2.5 py-1 text-[11.5px]"
            title={s.name}
          >
            <Icon className="h-3 w-3 text-muted-foreground shrink-0" />
            <span className="truncate max-w-[160px]">{s.name}</span>
          </button>
        );
      })}
      {overflow > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="rounded-full border border-border bg-surface hover:bg-surface-hover hover:border-foreground/30 transition-all px-2.5 py-1 text-[11.5px] text-muted-foreground"
        >
          {expanded ? "Show less" : `+${overflow} more`}
        </button>
      )}
    </div>
  );
}

/* Copy + Regenerate, shown under each finished assistant answer (left side). */
function stepLabel(s: AgentStep): { Icon: typeof Search; label: string } {
  if (s.tool === "search_workspace") {
    const q = (s.args?.query as string) ?? "";
    return { Icon: Search, label: q ? `Searched “${q}”` : "Searched the vault" };
  }
  if (s.tool === "read_document") {
    return { Icon: BookOpen, label: "Read a document" };
  }
  if (s.tool === "find_all_mentions") {
    const term = (s.args?.term as string) ?? (s.args?.query as string) ?? "";
    return { Icon: Search, label: term ? `Found every mention of “${term}”` : "Found all mentions" };
  }
  if (s.tool === "list_documents") {
    return { Icon: ListTree, label: "Listed documents" };
  }
  return { Icon: Telescope, label: s.tool };
}

function AgentTrace({ steps, live, synthStage }: { steps: AgentStep[]; live: boolean; synthStage?: string }) {
  // Controlled open-state: open while researching, collapse when done — but let
  // the user expand/collapse manually and respect their choice once they do.
  const [open, setOpen] = useState<string>(live ? "trace" : "");
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (touched) return; // user took control — stop auto-toggling
    setOpen(live ? "trace" : "");
  }, [live, touched]);

  const synthLabel = synthStage === "reviewing" ? "Reviewing for accuracy…"
    : synthStage === "revising" ? "Revising the synthesis…"
    : null;

  // Hide a step ONLY if it errored AND a later step succeeded (i.e. it was a
  // malformed call the agent recovered from). Otherwise keep it — we never want
  // to blank out the whole research trace.
  const hasLaterSuccess = (idx: number) =>
    steps.slice(idx + 1).some((s) => s.result !== undefined && !s.result.trimStart().startsWith("Error:"));
  const visible = steps.filter((s, i) => {
    const errored = s.result !== undefined && s.result.trimStart().startsWith("Error:");
    return !(errored && hasLaterSuccess(i));
  });
  // Only suppress entirely when there is genuinely nothing to show.
  if (steps.length === 0) return null;
  if (visible.length === 0 && !live) return null;

  return (
    <Accordion
      type="single"
      collapsible
      value={open}
      onValueChange={(v) => { setOpen(v); setTouched(true); }}
      className="w-full"
    >
      <AccordionItem value="trace" className="border-0 rounded-xl bg-primary/5 px-3">
        <AccordionTrigger className="text-xs uppercase tracking-[0.16em] text-primary/70 hover:no-underline py-2.5">
          <span className="flex items-center gap-2">
            <Telescope className="h-3.5 w-3.5" />
            {live ? "Researching…" : `Researched · ${visible.length} step${visible.length === 1 ? "" : "s"}`}
          </span>
        </AccordionTrigger>
        <AccordionContent className="pb-3">
          <ol className="space-y-2">
            {visible.map((s, i) => {
              const { Icon, label } = stepLabel(s);
              const pending = s.result === undefined;
              return (
                <li key={i} className="flex items-start gap-2 text-[13px]">
                  <Icon className={cn("h-3.5 w-3.5 mt-0.5 shrink-0", pending ? "text-primary animate-pulse" : "text-muted-foreground")} />
                  <div className="min-w-0">
                    <div className="text-foreground/90">{label}</div>
                    {s.result && (
                      <div className="text-[12px] text-muted-foreground/70 line-clamp-2 mt-0.5">{s.result}</div>
                    )}
                  </div>
                </li>
              );
            })}
            {live && synthLabel && (
              <li className="flex items-start gap-2 text-[13px]">
                <Sparkles className="h-3.5 w-3.5 mt-0.5 shrink-0 text-primary animate-pulse" />
                <div className="text-foreground/90">{synthLabel}</div>
              </li>
            )}
          </ol>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

function CopyButton({ text, className }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      title="Copy"
      className={cn(
        "h-6 w-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-surface-hover transition-colors",
        className,
      )}
    >
      {copied ? <Check className="h-3 w-3 text-emerald-400/80" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}

function MessageActions({
  content, canRegenerate, onRegenerate,
}: {
  content: string;
  canRegenerate: boolean;
  onRegenerate?: () => void;
}) {
  return (
    <div className="flex items-center gap-0.5 shrink-0">
      <CopyButton text={content} />
      {canRegenerate && (
        <button
          type="button"
          onClick={() => onRegenerate?.()}
          title="Regenerate"
          className="h-6 w-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-surface-hover transition-colors"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

/* A staged attachment: extracts on attach, tracks its own extraction state. */
interface StagedItem {
  id: number;
  file: File;
  saveToVault: boolean;
  media: boolean;                       // audio/video — transcribed (slower)
  status: "extracting" | "ready" | "error";
  extracted: api.InlineAttachment | null;
  error?: string;
}

/* A staged attachment chip — image thumbnail or a file pill, with a remove
   button and a "save to vault" toggle. Audio/video can't be inline, so they're
   shown as vault-only (they upload to the workspace instead). */
function StagedChip({ item, onRemove, onToggleVault }: {
  item: StagedItem; onRemove: () => void; onToggleVault: () => void;
}) {
  const { file, saveToVault, media: isMedia, status } = item;
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  const isImage = ["png", "jpg", "jpeg", "webp", "gif"].includes(ext);
  const isAudio = ["mp3", "wav", "m4a"].includes(ext);
  const isVideo = ["mp4", "mov", "mkv", "avi"].includes(ext);
  const Icon = isAudio ? FileAudio : isVideo ? FileVideo : FileText;

  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!isImage) return;
    // Guard: createObjectURL throws if `file` isn't a Blob/File. Never let a
    // preview crash the whole composer.
    let u: string | null = null;
    try {
      u = URL.createObjectURL(file);
      setUrl(u);
    } catch {
      setUrl(null);
    }
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [file, isImage]);

  return (
    <div className="group relative flex flex-col gap-1 rounded-lg border border-border bg-surface p-1.5 max-w-[220px]">
      <div className="flex items-center gap-2 pr-2">
        {isImage && url ? (
          <img src={url} alt={file.name} className="h-10 w-10 rounded object-cover shrink-0" />
        ) : (
          <div className="h-10 w-10 rounded bg-surface-hover flex items-center justify-center shrink-0">
            <Icon className="h-4 w-4 text-muted-foreground" />
          </div>
        )}
        <span className="text-[12px] truncate py-1">{file.name}</span>
        {status === "extracting" && (
          <span className="flex items-center gap-1 text-[10px] text-muted-foreground/80 shrink-0">
            <Loader2 className="h-3 w-3 animate-spin" />
            {isMedia ? "transcribing…" : "reading…"}
          </span>
        )}
        <button
          type="button"
          onClick={onRemove}
          title="Remove"
          className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-muted border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-surface-hover"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
      {status === "error" ? (
        <span className="text-[10px] text-destructive px-0.5">
          {item.error || "Couldn't read this file"}
        </span>
      ) : (
        <button
          type="button"
          onClick={onToggleVault}
          disabled={status === "extracting"}
          className={cn(
            "flex items-center gap-1.5 text-[10.5px] px-1 py-0.5 rounded transition-colors disabled:opacity-50",
            saveToVault ? "text-primary" : "text-muted-foreground/70 hover:text-foreground",
          )}
          title="Also save this file to your workspace for future questions"
        >
          <span className={cn(
            "h-3 w-3 rounded-sm border flex items-center justify-center",
            saveToVault ? "bg-primary border-primary" : "border-border",
          )}>
            {saveToVault && <Check className="h-2.5 w-2.5 text-primary-foreground" />}
          </span>
          Also save to workspace
        </button>
      )}
    </div>
  );
}

function EmptyChat({ onPick }: { onPick: (s: string) => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="h-full flex flex-col items-center justify-center px-6 text-center"
    >
      <div className="relative mb-6">
        <div className="absolute inset-0 bg-primary/10 blur-2xl rounded-full" />
        <div className="relative h-16 w-16 rounded-2xl bg-gradient-violet flex items-center justify-center">
          <Sparkles className="h-7 w-7 text-primary-foreground" />
        </div>
      </div>
      <h2 className="text-3xl font-semibold tracking-tight">
        Ask your <span className="text-gradient">second brain</span>
      </h2>
      <p className="mt-2 text-sm text-muted-foreground max-w-md">
        Grounded answers from your private files. Nothing leaves your machine.
      </p>
      <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-xl w-full">
        {SUGGESTIONS.map((s) => (
          <motion.button
            key={s}
            whileHover={{ y: -2 }}
            onClick={() => onPick(s)}
            className="text-left rounded-xl border border-border bg-card hover:bg-surface-hover hover:border-primary/40 transition-all px-4 py-3 text-sm"
          >
            <span className="text-muted-foreground">{s}</span>
          </motion.button>
        ))}
      </div>
    </motion.div>
  );
}

// The scrollable transcript is split into its own component so we can give it
// a `key={activeThreadId}` boundary upstream. When the user clicks a different
// thread the whole subtree unmounts — that's how we guarantee scroll position,
// streaming cursors, and stagger animations all reset cleanly instead of
// cross-fading between two unrelated histories.
function ChatTranscript({
  messages,
  onPickSuggestion,
  onRegenerate,
  onEdit,
  isStreaming,
}: {
  messages: ChatMessage[];
  onPickSuggestion: (s: string) => void;
  onRegenerate: () => void;
  onEdit: (index: number, newText: string) => void;
  isStreaming: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  // Last assistant message gets always-visible actions + the regenerate button.
  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;
  // Only the LAST user message is editable (non-destructive: nothing after it
  // except possibly the final answer, so editing just re-asks).
  const lastUserId = [...messages].reverse().find((m) => m.role === "user")?.id;

  return (
    <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto">
      <div className="max-w-3xl mx-auto px-6 py-8">
        {messages.length === 0 ? (
          <div className="min-h-[55vh]">
            <EmptyChat onPick={onPickSuggestion} />
          </div>
        ) : (
          <div className="space-y-8">
            <AnimatePresence initial={false}>
              {messages.map((m, i) => (
                <MessageBlock
                  key={m.id}
                  msg={m}
                  index={i}
                  isLast={m.id === lastAssistantId}
                  isLastUser={m.id === lastUserId}
                  isStreaming={isStreaming}
                  onRegenerate={onRegenerate}
                  onEdit={onEdit}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
}

export function ChatView() {
  const { messages, sendMessage, regenerateLast, editMessage, isStreaming, stopStreaming, activeThread, activeThreadId, activeWorkspace, refreshDocuments } = useMindvault();
  const [input, setInput] = useState("");
  // Each staged file extracts IMMEDIATELY on attach (in parallel with the user
  // typing), so by Send time the text is usually already there. saveToVault
  // (default off) also ingests it into the workspace. Media files don't extract
  // inline — they're vault-only.
  const [staged, setStaged] = useState<StagedItem[]>([]);
  const stagedIdRef = useRef(0);
  // Guards against React StrictMode double-invoking handlers: each staged id
  // only ever kicks off extraction once.
  const extractStartedRef = useRef<Set<number>>(new Set());
  const [attachError, setAttachError] = useState<string | null>(null);
  const [agentic, setAgentic] = useState(false);
  const [deepSynthesis, setDeepSynthesis] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [isStreaming, activeThreadId]);

  // Auto-grow the composer to fit the text (like ChatGPT/Claude): reset to
  // measure scrollHeight, then set height to it, capped by CSS max-height
  // (max-h-40) after which it scrolls. Runs whenever the input changes.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [input]);

  const isMediaFile = (name: string) => {
    const ext = name.toLowerCase().split(".").pop() ?? "";
    return ["mp3", "wav", "m4a", "mp4", "mov", "mkv", "avi"].includes(ext);
  };

  // Extract ONE staged item's text (no vault write — that's deferred to send).
  const startExtraction = (item: StagedItem) => {
    if (extractStartedRef.current.has(item.id)) return; // dedupe (StrictMode)
    extractStartedRef.current.add(item.id);
    api.extractInline(item.file)
      .then((res) => setStaged((prev) => prev.map((s) =>
        s.id === item.id ? { ...s, status: "ready", extracted: res } : s)))
      .catch((e) => setStaged((prev) => prev.map((s) =>
        s.id === item.id ? { ...s, status: "error",
          error: e instanceof Error ? e.message : "Couldn't read this file." } : s)));
  };

  const addStaged = (files: File[]) => {
    if (!files.length) return;
    setAttachError(null);
    const items: StagedItem[] = files.map((file) => ({
      id: ++stagedIdRef.current,
      file,
      saveToVault: true,                  // default on; honored at SEND, not now
      media: isMediaFile(file.name),      // audio/video — transcribed (slower)
      status: "extracting",
      extracted: null,
    }));
    setStaged((prev) => [...prev, ...items]);
    items.forEach(startExtraction);       // extract only — nothing saved yet
  };

  const removeStaged = (id: number) => {
    setStaged((prev) => prev.filter((s) => s.id !== id));
    extractStartedRef.current.delete(id);
  };

  // Pure flag toggle — no network side-effects (nothing is in the vault yet).
  const toggleSaveToVault = (id: number) =>
    setStaged((prev) => prev.map((s) => (s.id === id ? { ...s, saveToVault: !s.saveToVault } : s)));

  const submit = async (text: string) => {
    if (isStreaming || !activeThreadId) return;
    const hasFiles = staged.length > 0;
    const hasText = !!text.trim();
    if (!hasFiles && !hasText) return;

    // If any attachment is still extracting/transcribing, wait — block send
    // until it's ready (audio especially can take a while).
    if (staged.some((s) => s.status === "extracting")) {
      setAttachError("Still reading an attached file… one moment.");
      return;
    }
    if (staged.some((s) => s.status === "error")) {
      setAttachError("An attached file couldn't be read. Remove it to continue.");
      return;
    }
    setAttachError(null);

    // Inline attachments = the extracted text from every ready file (capped copy).
    const inlineAttachments: api.InlineAttachment[] = staged
      .filter((s) => s.extracted)
      .map((s) => s.extracted as api.InlineAttachment);

    // Persist to the vault NOW (at send), honoring each toggle — reusing the
    // already-extracted full text so audio isn't transcribed again.
    const wsId = activeWorkspace?.id;
    const toSave = staged.filter((s) => s.saveToVault && s.extracted && wsId);
    setStaged([]);
    setInput("");
    if (toSave.length && wsId) {
      Promise.all(toSave.map((s) => {
        const ex = s.extracted as api.InlineAttachment;
        return api.saveDocumentFromText(wsId, ex.filename, ex.fullText ?? ex.text, ex.kind ?? "text");
      }))
        .then(() => refreshDocuments())   // vault list updates without a hard refresh
        .catch(() => {});
    }

    if (hasText || inlineAttachments.length) {
      await sendMessage(text, agentic || deepSynthesis, deepSynthesis, inlineAttachments);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(input);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* `key` is the thread-switch boundary — see ChatTranscript comment. */}
      <ChatTranscript
        key={activeThreadId ?? "no-thread"}
        messages={messages}
        onPickSuggestion={(s) => void submit(s)}
        onRegenerate={() => void regenerateLast()}
        onEdit={(i, text) => void editMessage(i, text)}
        isStreaming={isStreaming}
      />

      {/* Composer — pinned at the bottom in normal flow, so it never overlaps
          the transcript. A soft fade rises from it into the scroll area. */}
      <div className="shrink-0 relative">
        <div className="pointer-events-none absolute -top-8 left-0 right-0 h-8 bg-gradient-to-t from-background to-transparent" />
        <div className="max-w-3xl mx-auto w-full px-6 pb-5 pt-1">
          <form
            onSubmit={onSubmit}
            className={cn(
              "glass rounded-2xl border border-border shadow-elegant transition-all",
              "focus-within:border-foreground/30",
            )}
          >
            {/* Staged attachments preview (expands the composer, Gemini-style) */}
            {staged.length > 0 && (
              <div className="flex flex-wrap gap-2 px-3 pt-3">
                {staged.map((s) => (
                  <StagedChip
                    key={s.id}
                    item={s}
                    onRemove={() => removeStaged(s.id)}
                    onToggleVault={() => toggleSaveToVault(s.id)}
                  />
                ))}
              </div>
            )}
            {attachError && (
              <div className="px-4 pt-2 text-[12px] text-destructive">{attachError}</div>
            )}

            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submit(input);
                }
              }}
              rows={1}
              placeholder={
                staged.length > 0
                  ? "Add a caption or question… (optional)"
                  : activeThread
                  ? `Ask in ${activeThread.title}…`
                  : "Ask anything about your knowledge…"
              }
              className="w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[15px] placeholder:text-muted-foreground/70 outline-none max-h-40 overflow-y-auto"
              style={{ minHeight: 44 }}
            />
            <div className="flex items-center justify-between px-2.5 pb-2.5 pt-1">
              <div className="flex items-center gap-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.pptx,.xlsx,.csv,.json,.rtf,.txt,.md,.png,.jpg,.jpeg,.webp,.gif,.mp3,.wav,.m4a,.mp4,.mov"
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    addStaged(files);
                    e.target.value = ""; // allow re-selecting the same file
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 text-xs text-muted-foreground"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  Attach
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setAgentic((v) => !v)}
                  title={agentic
                    ? "Agent mode: the model will search and read your documents before answering"
                    : "Turn on Agent mode for multi-step research across your documents"}
                  className={cn(
                    "h-8 gap-1.5 text-xs transition-colors",
                    agentic
                      ? "text-primary bg-primary/10 hover:bg-primary/15"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Telescope className="h-3.5 w-3.5" />
                  Agent{agentic ? " · on" : ""}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeepSynthesis((v) => !v)}
                  title={deepSynthesis
                    ? "Deep Synthesis: decompose the question, compare sources in a matrix, and self-check before answering (slower, multi-step)"
                    : "Turn on Deep Synthesis for cross-document analysis — comparing and reconciling multiple documents"}
                  className={cn(
                    "h-8 gap-1.5 text-xs transition-colors",
                    deepSynthesis
                      ? "text-primary bg-primary/10 hover:bg-primary/15"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Synthesis{deepSynthesis ? " · on" : ""}
                </Button>
                <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground">
                  <Cpu className="h-3.5 w-3.5" />
                  Gemma 4 · 31B
                  <ChevronDown className="h-3 w-3" />
                </Button>
              </div>
              {isStreaming ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => stopStreaming()}
                  title="Stop generating"
                  className="h-8 w-8 p-0 bg-foreground/90 text-background hover:bg-foreground"
                >
                  <Square className="h-3 w-3 fill-current" />
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="sm"
                  disabled={(!input.trim() && staged.length === 0) || !activeThreadId}
                  className="h-8 w-8 p-0 bg-primary text-primary-foreground hover:opacity-90 transition-opacity disabled:bg-surface-hover disabled:text-muted-foreground/50 disabled:border disabled:border-border disabled:opacity-100"
                >
                  <Send className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </form>
          <div className="text-center text-[10px] uppercase tracking-[0.18em] text-muted-foreground/60 mt-2">
            Local · Private · Grounded in your vault
          </div>
        </div>
      </div>
    </div>
  );
}

