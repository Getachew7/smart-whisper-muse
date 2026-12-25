import { useEffect, useMemo, useRef, useState, FormEvent, DragEvent } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown, Send, Paperclip, Cpu, Mic, Sparkles, FileText, FileAudio, FileVideo, FileImage, Square, Copy, Check, RotateCcw, X, Pencil, Telescope, Search, BookOpen, ListTree, Loader2, ShieldAlert, ShieldCheck, Download } from "lucide-react";
import { useMindvault, ChatMessage, FileKind, AgentStep, SourceRef } from "@/context/MindvaultContext";
import { Popover, PopoverContent, PopoverTrigger, PopoverClose } from "@/components/ui/popover";
import * as api from "@/lib/api/mindvault";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Markdown } from "@/components/Markdown";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { buildHighlightRegex, HighlightedText } from "@/lib/highlight";
import { DocReader, OpenDoc } from "@/components/DocReader";
import { targetAt, targetsOf } from "@/lib/cite";
import { numberCitations } from "@/lib/cite-numbers";
import { useAccount } from "@/components/AccountGate";
import { useModelInfo } from "@/hooks/use-model-info";

/** What is true with the current settings, not a promise. */
function WhereContentGoes() {
  const info = useModelInfo();
  if (!info) return null;
  return info.sendsTo.length === 0 ? (
    <>Nothing is sent to an outside service.</>
  ) : (
    <>Questions and content from your files are sent to {info.sendsTo.join(" and ")} for processing.</>
  );
}

const SUGGESTIONS = [
  "Summarize my last meeting",
  "Review my tax document",
  "What did we decide about the roadmap?",
  "Pull key numbers from Q3 finance report",
];

// File types the composer accepts. Shared by the picker's `accept` attribute
// and the drag-and-drop filter so the two never drift apart.
const ACCEPT_EXTENSIONS =
  ".pdf,.docx,.pptx,.xlsx,.csv,.json,.rtf,.txt,.md,.png,.jpg,.jpeg,.webp,.gif,.mp3,.wav,.m4a,.mp4,.mov";
const ACCEPTED_EXT_SET = new Set(ACCEPT_EXTENSIONS.split(","));
function isAcceptedFile(name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot >= 0 && ACCEPTED_EXT_SET.has(name.slice(dot).toLowerCase());
}

function sourceIcon(kind: FileKind) {
  if (kind === "audio") return FileAudio;
  if (kind === "video") return FileVideo;
  if (kind === "image") return FileImage;
  return FileText;
}

function formatTime(ms?: number): string {
  if (!ms) return "";
  try {
    const d = new Date(ms);
    const now = new Date();
    const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (d.toDateString() === now.toDateString()) return time;
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
    const date = d.toLocaleDateString([], {
      month: "short",
      day: "numeric",
      ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
    });
    return `${date}, ${time}`;
  } catch {
    return "";
  }
}

function MessageBlock({
  msg, index, isLast, isLastUser, onRegenerate, onEdit, isStreaming, query, onOpenDocument,
}: {
  msg: ChatMessage;
  index: number;
  isLast?: boolean;
  isLastUser?: boolean;
  onRegenerate?: () => void;
  onEdit?: (index: number, newText: string) => void;
  isStreaming?: boolean;
  query?: string;
  onOpenDocument?: (d: OpenDoc) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(msg.content);
  const { documents } = useMindvault();
  const vault = useMemo(() => vaultFiles(documents), [documents]);

  // Citations in the answer are small numbers that match the list of sources under it, and
  // open the file at the point they are cited for. Without that list the names stay.
  const listed = !!msg.streaming || !!msg.sources?.length;
  const { text: numberedText, files: numbered } = useMemo(
    () => (msg.role === "assistant" && listed ? numberCitations(msg.content, vault.names) : { text: msg.content, files: [] }),
    [msg.role, msg.content, listed, vault],
  );
  const claims = msg.provenance?.claims;
  const cites = useMemo(
    () => ({
      names: vault.names,
      numbered,
      open: (name: string, before: string, after: string) => {
        const id = vault.idOf("", name);
        if (id) onOpenDocument?.({ documentId: id, filename: name, query, ...targetAt({ content: msg.content, claims }, { id, name }, before, after) });
      },
    }),
    [vault, numbered, msg.content, claims, query, onOpenDocument],
  );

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
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="group flex flex-col items-end"
      >
        {msg.attachments && msg.attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-1.5 justify-end max-w-[80%]">
            {msg.attachments.map((name, i) => (
              <button
                key={`${name}-${i}`}
                type="button"
                disabled={!vault.idOf("", name)}
                onClick={() => onOpenDocument?.({ documentId: vault.idOf("", name)!, filename: name })}
                title={vault.idOf("", name) ? `Open ${name}` : `${name} is not saved in your vault, so it can't be opened`}
                className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 text-[11.5px] text-muted-foreground transition-colors enabled:hover:text-foreground enabled:hover:border-foreground/30"
              >
                <Paperclip className="h-3 w-3 shrink-0" />
                <span className="truncate max-w-[180px]">{name}</span>
              </button>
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

  const quiet = cn("transition-opacity", !isLast && "opacity-60 group-hover:opacity-100 focus-within:opacity-100");

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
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
          <div>
            <div className="thinking-dots py-1" aria-label="Thinking">
              <span /><span /><span />
            </div>
            <SlowReplyNote progress={(msg.thinking?.length ?? 0) + (msg.steps?.length ?? 0)} />
          </div>
        ) : (
          <div>
            <Markdown content={numberedText} cites={cites} />
            {msg.streaming && (
              <span className="thinking-dots ml-1 align-middle inline-flex">
                <span /><span /><span />
              </span>
            )}
          </div>
        )}

        {/* Actions and sources. Always the same height: rows that open under the pointer push the
            page away from it, which closes them again, and so on. Older answers are only dimmed. */}
        {!msg.streaming && msg.content && (
          <div className={cn("flex items-start justify-between gap-3 pt-1", quiet)}>
            <MessageActions
              content={msg.content}
              canRegenerate={!!isLast && !isStreaming}
              onRegenerate={onRegenerate}
            />
            {msg.sources && msg.sources.length > 0 ? (
              <SourceList msg={msg} numbered={numbered} vault={vault} query={query} onOpenDocument={onOpenDocument} />
            ) : (
              <span
                className="inline-flex items-center gap-1.5 pt-1 text-[11px] text-muted-foreground"
                title="This answer didn't use any of your documents or attached files — verify it independently."
              >
                <ShieldAlert className="h-3 w-3 shrink-0" />
                Not based on your documents
              </span>
            )}
          </div>
        )}

        {/* Claim-level provenance: each sentence mapped to its supporting passage, unsupported
            claims flagged. One line until clicked. */}
        {!msg.streaming && msg.provenance && msg.provenance.claims.length > 0 && (
          <div className={quiet}>
            <ProvenancePanel provenance={msg.provenance} vault={vault} query={query} onOpenDocument={onOpenDocument} />
          </div>
        )}
      </div>
    </motion.div>
  );
}

/** Finds the document behind a source: by id, or by name for a file that was attached, or that
 *  was deleted and uploaded again. */
interface Vault {
  names: string[];
  idOf: (id: string | undefined, name: string) => string | undefined;
}
function vaultFiles(documents: { id: string; name: string }[]): Vault {
  const ids = new Set(documents.map((d) => d.id));
  const byName = new Map(documents.map((d) => [d.name.toLowerCase(), d.id]));
  return {
    names: documents.map((d) => d.name),
    idOf: (id, name) => (id && (ids.has(id) || !ids.size) ? id : byName.get(name.toLowerCase())),
  };
}

/* Source chips: shows a few inline, hides the rest behind a "+N more" toggle. */
function SourceList({
  msg,
  numbered,
  vault,
  query,
  onOpenDocument,
}: {
  msg: ChatMessage;
  /** The files cited by number in the answer, in that order. */
  numbered: string[];
  vault: Vault;
  query?: string;
  onOpenDocument?: (d: OpenDoc) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const highlight = buildHighlightRegex(query);
  // Numbered files first, in the answer's order, then the others that were used.
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const sources: SourceRef[] = [
    ...numbered.map(
      (name) =>
        msg.sources?.find((s) => same(s.name, name)) ?? { id: vault.idOf("", name) ?? "", name, kind: "text" as FileKind },
    ),
    ...(msg.sources ?? []).filter((s) => !numbered.some((name) => same(s.name, name))),
  ];
  // Every number in the text should be findable here without a click, within reason.
  const MAX_INLINE = Math.max(3, Math.min(numbered.length, 6));
  const overflow = sources.length - MAX_INLINE;
  const visible = expanded ? sources : sources.slice(0, MAX_INLINE);

  return (
    <div className="flex flex-wrap justify-end gap-1.5 min-w-0 max-w-[60%]">
      {visible.map((s, n) => {
        // No id: a file attached to the message, not a document in the vault.
        const attached = !s.id;
        const Icon = attached ? Paperclip : sourceIcon(s.kind);
        const count = s.references ?? 0;
        const id = vault.idOf(s.id, s.name);
        const target = targetsOf(
          { content: msg.content, claims: msg.provenance?.claims },
          { id: s.id, name: s.name, passages: s.chunks?.map((c) => c.text) },
        );
        // What the answer took from this file: the lines it was checked against, or what was found.
        const shown = target.targets.length ? target.targets : (s.chunks ?? []).map((c) => c.text);
        return (
          <Popover key={s.id || `attached-${n}`}>
            <PopoverTrigger asChild>
              <button
                className={cn(
                  "group flex items-center gap-1.5 rounded-full border bg-source text-source-foreground hover:border-source-foreground/35 transition-all px-2.5 py-1 text-[11.5px]",
                  s.readInFull ? "border-source-foreground/15" : "border-dashed border-source-foreground/30",
                )}
                title={
                  attached
                    ? `Attached to your message${s.readInFull ? "" : ", only partly read"} — ${s.name}`
                    : s.readInFull
                    ? `Read in full — ${s.name}`
                    : `Found via search, not read in full — ${s.name}`
                }
              >
                {n < numbered.length ? (
                  <span className="shrink-0 text-[10.5px] font-semibold tabular-nums">{n + 1}</span>
                ) : (
                  <Icon className="h-3 w-3 text-source-foreground/70 shrink-0" />
                )}
                <span className="truncate max-w-[180px]">{s.name}</span>
                {s.readInFull ? (
                  count > 0 && <span className="text-source-foreground/60">· {count}</span>
                ) : attached ? null : (
                  <Search className="h-2.5 w-2.5 text-source-foreground/50 shrink-0" />
                )}
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 p-0 overflow-hidden">
              <div className="flex items-center gap-2 border-b border-border bg-surface px-3 py-2">
                <Icon className="h-3.5 w-3.5 text-source-foreground shrink-0" />
                <span className="flex-1 truncate text-[12.5px] font-medium text-foreground" title={s.name}>
                  {s.name}
                </span>
                {s.readInFull ? (
                  <span className="shrink-0 rounded-full bg-source text-source-foreground text-[10.5px] px-2 py-0.5">
                    read in full
                  </span>
                ) : attached ? (
                  <span className="shrink-0 rounded-full bg-source text-source-foreground text-[10.5px] px-2 py-0.5">
                    partly read
                  </span>
                ) : (
                  <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-source text-source-foreground text-[10.5px] px-2 py-0.5">
                    <Search className="h-2.5 w-2.5" /> via search
                  </span>
                )}
              </div>
              <div className="max-h-[min(18rem,calc(var(--radix-popover-content-available-height)-6rem))] space-y-2.5 overflow-y-auto px-3 py-2.5">
                {shown.length > 0 ? (
                  shown.slice(0, 6).map((text, i) => (
                    <p
                      key={i}
                      className="border-l-2 border-source-foreground/30 pl-2.5 text-[12px] leading-[1.55] text-muted-foreground"
                    >
                      <HighlightedText text={text} re={highlight} />
                    </p>
                  ))
                ) : attached ? (
                  <p className="text-[12px] leading-[1.55] text-muted-foreground">
                    You attached this file to your message.{" "}
                    {s.readInFull
                      ? "The AI was given all of its text."
                      : "It was too long for the AI, which was given only the first part."}
                  </p>
                ) : s.readInFull ? (
                  <p className="text-[12px] leading-[1.55] text-muted-foreground">
                    The agent read this document in full
                    {count > 0 ? ` (${count} chunk${count === 1 ? "" : "s"})` : ""} — the answer is grounded in its complete text.
                  </p>
                ) : (
                  <p className="text-[12px] text-muted-foreground">No passage preview available for this source.</p>
                )}
              </div>
              {!id && (
                <p className="border-t border-border bg-surface px-3 py-2 text-[11px] text-muted-foreground">
                  {attached
                    ? "This file wasn't saved to your vault, so it can't be opened here."
                    : "This file is no longer in your vault."}
                </p>
              )}
              {onOpenDocument && id && (
                <div className="border-t border-border bg-surface px-3 py-2">
                  <PopoverClose asChild>
                <button
                    type="button"
                    onClick={() =>
                      onOpenDocument({
                        documentId: id,
                        filename: s.name,
                        ...target,
                        query,
                      })
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-[12px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    {target.targets.length + target.about.length > 0 ? "Open at the cited passage" : "Open full document"}
                  </button>
                </PopoverClose>
                </div>
              )}
            </PopoverContent>
          </Popover>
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

/** Says something when a model has been silent for a while, so waiting doesn't look like a
 *  failure. The backend gives up by itself after about a minute and a half. */
function SlowReplyNote({ progress }: { progress: number }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), 20_000);
    return () => clearTimeout(timer);
  }, [progress]);
  if (!slow) return null;
  return (
    <p className="text-[12px] text-muted-foreground" role="status">
      The model hasn't replied yet. If it stays busy, you'll see an error here, or you can stop and choose another model.
    </p>
  );
}

/* Claim-level provenance panel: the answer's verification verdict, and on expand,
   each claim mapped to its supporting passage. Follows the app's semantic colors —
   `source` (sage/olive) for grounded, `caution` (sand/bronze) for flagged. A flagged
   claim is "verify this", not a failure, so it uses caution rather than destructive
   (which is reserved for errors). Structure mirrors the Thinking accordion and the
   source-chunk previews. */
function ProvenancePanel({
  provenance,
  vault,
  query,
  onOpenDocument,
}: {
  provenance: { claims: api.ProvenanceClaim[]; summary: api.ProvenanceSummary };
  vault: Vault;
  query?: string;
  onOpenDocument?: (d: OpenDoc) => void;
}) {
  const { claims } = provenance;
  if (!claims || claims.length === 0) return null;

  const highlight = buildHighlightRegex(query);
  const statusOf = (c: api.ProvenanceClaim) => c.status ?? (c.grounded ? "supported" : "not_found");
  const count = (s: string) => claims.filter((c) => statusOf(c) === s).length;
  const supported = count("supported");
  const partial = count("partial");
  const notFound = count("not_found");
  const hasFlagged = supported < claims.length;
  // Saved before the stricter check: those results measured similarity, not support.
  const isOldCheck = claims.every((c) => c.status === undefined);
  const headline = [
    `${supported} of ${claims.length} ${isOldCheck ? "matched" : "supported"}`,
    partial > 0 ? `${partial} partly` : "",
    notFound > 0 ? `${notFound} not found` : "",
  ].filter(Boolean).join(" · ");

  return (
    <Accordion type="single" collapsible className="w-full">
      <AccordionItem
        value="provenance"
        className={cn(
          "border-0 rounded-xl px-3",
          hasFlagged ? "bg-caution/40" : "bg-source/30",
        )}
      >
        <AccordionTrigger className="text-xs uppercase tracking-[0.16em] hover:no-underline py-2.5">
          <span
            className={cn(
              "flex items-center gap-2",
              hasFlagged ? "text-caution-foreground" : "text-source-foreground",
            )}
          >
            {hasFlagged ? (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            )}
            {headline}
          </span>
        </AccordionTrigger>
        <AccordionContent className="pb-3">
          {isOldCheck && (
            <p className="mb-2 text-[11px] text-muted-foreground">
              Checked by an older, less reliable method. Ask again for a current check.
            </p>
          )}
          <ul className="space-y-2.5">
            {claims.map((c, i) => {
              const status = statusOf(c);
              const lines = c.excerpts?.length ? c.excerpts : c.excerpt ? [c.excerpt] : [];
              return (
              <li
                key={i}
                className={cn(
                  "rounded-lg border bg-surface px-3 py-2",
                  status === "supported" ? "border-border/60" : "border-caution-foreground/30",
                )}
              >
                <p className="text-[12.5px] leading-[1.5] text-foreground">{c.claim}</p>
                {status !== "not_found" ? (
                  <div className="mt-1.5 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span className="flex min-w-0 flex-col items-start gap-1">
                        {/* A claim that sums up several documents names them all. */}
                        {(c.source_id ? [c.source] : c.source.split(", ")).map((name) => {
                          const id = vault.idOf(c.source_id, name);
                          return (
                            <button
                              key={name}
                              type="button"
                              disabled={!id || !onOpenDocument}
                              onClick={() =>
                                onOpenDocument?.({ documentId: id!, filename: name, targets: lines, about: [c.claim], query })
                              }
                              title={id ? `Open ${name} at this passage` : `${name} is not in your vault, so it can't be opened`}
                              className="group/open inline-flex max-w-full items-center gap-1.5 text-left text-source-foreground transition-colors enabled:hover:text-source-foreground/70 disabled:text-muted-foreground"
                            >
                              <FileText className="h-3 w-3 shrink-0" />
                              <span className="truncate underline-offset-2 group-enabled/open:group-hover/open:underline">{name}</span>
                            </button>
                          );
                        })}
                      </span>
                      <span
                        className={cn(
                          "shrink-0",
                          status === "supported" ? "text-muted-foreground/60" : "text-caution-foreground",
                        )}
                      >
                        · {isOldCheck ? "matched" : status === "supported" ? "supported" : "partly supported"}
                      </span>
                    </div>
                    {lines.map((line, k) => (
                      <p
                        key={k}
                        className="border-l-2 border-source-foreground/30 pl-2.5 text-[12px] leading-[1.55] text-muted-foreground"
                      >
                        <HighlightedText text={line} re={highlight} />
                      </p>
                    ))}
                    {status === "partial" && (
                      <p className="text-[11px] text-caution-foreground">
                        {c.reason === "source"
                          ? `Found in ${c.source}, but the answer says ${c.missing?.[0] ?? "another date"}. It may be credited to the wrong document.`
                          : c.reason === "combined"
                          ? "This sums up several documents, so no single passage shows it."
                          : c.reason === "opposite"
                          ? "The quoted text may say the opposite. Check it before relying on this."
                          : c.reason === "subject"
                            ? "The value matches, but the quoted text may be about something else."
                          : c.missing?.length
                            ? `Not in the quoted text: ${c.missing.join(", ")}`
                            : "Similar, but not clearly the same. Check it before relying on this."}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-caution-foreground">
                    <ShieldAlert className="h-3 w-3 shrink-0" />
                    Not found in the sources this answer used. Verify it before relying on it.
                  </div>
                )}
              </li>
              );
            })}
          </ul>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

/* Maps an agent tool-call to a human-readable label + icon for the trace. */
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
      {copied ? <Check className="h-3 w-3 text-source-foreground" /> : <Copy className="h-3 w-3" />}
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
        <div className="relative h-16 w-16 rounded-2xl bg-primary flex items-center justify-center">
          <Sparkles className="h-7 w-7 text-primary-foreground" />
        </div>
      </div>
      <h2 className="font-serif text-3xl font-medium tracking-tight text-foreground">
        Ask your <span className="text-primary">second brain</span>
      </h2>
      <p className="mt-2 text-sm text-muted-foreground max-w-md">
        Grounded answers from your files. <WhereContentGoes />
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
  onOpenDocument,
}: {
  messages: ChatMessage[];
  onPickSuggestion: (s: string) => void;
  onRegenerate: () => void;
  onEdit: (index: number, newText: string) => void;
  isStreaming: boolean;
  onOpenDocument?: (d: OpenDoc) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const atBottomRef = useRef(true);

  // Track distance from the bottom so we can (a) show a jump-to-latest button when
  // the user has scrolled up, and (b) avoid yanking them back down mid-read.
  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distanceFromBottom < 80;
    atBottomRef.current = near;
    setAtBottom(near);
  };

  const scrollToBottom = () => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  };

  // Auto-follow new messages ONLY when the user is already near the bottom; if
  // they've scrolled up to read history, leave their position and show the button.
  useEffect(() => {
    if (atBottomRef.current) {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    }
  }, [messages]);

  // Last assistant message gets always-visible actions + the regenerate button.
  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;
  // Only the LAST user message is editable (non-destructive: nothing after it
  // except possibly the final answer, so editing just re-asks).
  const lastUserId = [...messages].reverse().find((m) => m.role === "user")?.id;

  return (
    <div className="relative flex-1 min-h-0">
      <div ref={scrollRef} onScroll={handleScroll} className="h-full overflow-y-auto">
        <div className="max-w-3xl mx-auto px-6 py-8">
        {messages.length === 0 ? (
          <div className="min-h-[55vh]">
            <EmptyChat onPick={onPickSuggestion} />
          </div>
        ) : (
          <div className="space-y-8">
            <AnimatePresence initial={false}>
              {messages.map((m, i) => {
                // The asked question = nearest preceding user message; used to
                // highlight matching terms inside this reply's source passages.
                let query = "";
                if (m.role === "assistant") {
                  for (let j = i - 1; j >= 0; j--) {
                    if (messages[j].role === "user") { query = messages[j].content; break; }
                  }
                }
                return (
                  <MessageBlock
                    key={m.id}
                    msg={m}
                    index={i}
                    query={query}
                    isLast={m.id === lastAssistantId}
                    isLastUser={m.id === lastUserId}
                    isStreaming={isStreaming}
                    onRegenerate={onRegenerate}
                    onEdit={onEdit}
                    onOpenDocument={onOpenDocument}
                  />
                );
              })}
            </AnimatePresence>
          </div>
        )}
        </div>
      </div>

      <AnimatePresence>
        {!atBottom && messages.length > 0 && (
          <motion.button
            type="button"
            onClick={scrollToBottom}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.15 }}
            aria-label="Scroll to latest message"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface text-muted-foreground shadow-md transition-colors hover:bg-muted hover:text-foreground"
          >
            <ChevronDown className="h-4 w-4" />
          </motion.button>
        )}
      </AnimatePresence>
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
  const [dragActive, setDragActive] = useState(false);
  const dragDepth = useRef(0); // nested dragenter/leave counter (children fire events too)
  const [openDoc, setOpenDoc] = useState<OpenDoc | null>(null);
  const [settings, setSettings] = useState<api.ApiSettings | null>(null);
  const isAdmin = useAccount().user.role === "admin"; // the model is one setting for everyone

  const loadSettings = () => {
    api.getSettings().then(setSettings).catch(() => {
      /* leave the pills as neutral fallbacks if settings can't be read */
    });
  };
  useEffect(() => {
    if (isAdmin) loadSettings();
  }, [isAdmin]);

  // Switch the active LLM / transcription provider straight from the composer,
  // writing to the SAME settings the Settings page uses (so the backend and the
  // header stay in sync). updateSettings returns the fresh config, which
  // re-labels the pills live — no trip to Settings, no restart.
  const switchLlmProvider = async (provider: string) => {
    try {
      setSettings(await api.updateSettings({ llm_provider: provider }));
      window.dispatchEvent(new Event("mindvault:settings-changed"));
    } catch {
      /* ignore; the pill stays on the current provider */
    }
  };
  const switchTranscription = async (provider: string) => {
    try {
      setSettings(await api.updateSettings({ transcription_provider: provider }));
      window.dispatchEvent(new Event("mindvault:settings-changed"));
    } catch {
      /* ignore */
    }
  };

  const modelLabel = settings ? api.llmLabel(settings).model : null;
  // Only providers that are actually configured (key/endpoint/model saved) are
  // offered. Local is always available when Ollama is running.
  const llmChoices = settings
    ? [
        { value: "CLOUD", label: "Google", model: settings.cloudModel, ready: settings.hasGoogleKey && !!settings.cloudModel },
        { value: "CEREBRAS", label: "Cerebras", model: settings.cerebrasModel, ready: settings.hasCerebrasKey && !!settings.cerebrasModel },
        { value: "CUSTOM", label: "Custom", model: settings.customModel, ready: !!settings.customBaseUrl && !!settings.customModel },
        { value: "LOCAL", label: "Local (Ollama)", model: settings.localModel, ready: !!settings.localModel },
      ].filter((p) => p.ready)
    : [];
  const tChoices = settings
    ? [
        { value: "LOCAL", label: "Local", ready: true },
        { value: "GEMINI", label: "Gemini", ready: settings.hasGoogleKey },
        { value: "GROQ", label: "Groq", ready: settings.hasGroqKey },
        { value: "DEEPGRAM", label: "Deepgram", ready: settings.hasDeepgramKey },
      ].filter((p) => p.ready)
    : [];
  const activeLlm = (settings?.llmProvider || "").toUpperCase();
  const activeT = (settings?.transcriptionProvider || "").toUpperCase();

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

  // --- Drag-and-drop attach -------------------------------------------------
  // Drops route through the exact same staging path as the Attach button
  // (addStaged → per-file extraction). We only react to file drags, and we
  // filter dropped files to ACCEPT_EXTENSIONS since the OS doesn't enforce the
  // picker's `accept` for drag-and-drop.
  const dragHasFiles = (e: DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes("Files");

  const onDragEnter = (e: DragEvent) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragActive(true);
  };
  const onDragOver = (e: DragEvent) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };
  const onDragLeave = (e: DragEvent) => {
    if (!dragHasFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  };
  const onDrop = (e: DragEvent) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    const dropped = Array.from(e.dataTransfer.files ?? []);
    if (!dropped.length) return;
    const ok = dropped.filter((f) => isAcceptedFile(f.name));
    if (ok.length) addStaged(ok);
    const skipped = dropped.length - ok.length;
    if (skipped > 0) {
      setAttachError(`${skipped} file${skipped === 1 ? "" : "s"} skipped — unsupported type.`);
    }
  };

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
        return api.saveDocumentFromText(wsId, ex.filename, ex.fullText ?? ex.text, ex.kind ?? "text", ex.originalRef);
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

  // Turns we actually export: any settled message with text.
  const exportableTurns = () => messages.filter((m) => m.content && !m.streaming);
  const safeFileName = () =>
    (activeThread?.title ?? "conversation")
      .replace(/[^\w\d -]+/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 60) || "conversation";

  // Export the open conversation as Markdown — just the Q&A, with each answer's
  // cited documents listed only when sources are actually present. Built from the
  // messages already in memory; no backend round-trip.
  const exportConversation = () => {
    const real = exportableTurns();
    if (real.length === 0) return;
    const title = activeThread?.title ?? "Conversation";
    const out: string[] = [
      `# ${title}`,
      "",
      `_Exported from MindVault · ${activeWorkspace?.name ?? ""} · ${new Date().toLocaleString()}_`,
      "",
    ];
    for (const m of real) {
      out.push(m.role === "user" ? "## You" : "## MindVault", "", m.content, "");
      if (m.role !== "user" && m.sources && m.sources.length > 0) {
        out.push("**Sources:**");
        for (const s of m.sources) {
          const refs = s.references ? ` (${s.references} reference${s.references === 1 ? "" : "s"})` : "";
          out.push(`- ${s.name}${refs}`);
        }
        out.push("");
      }
    }
    const blob = new Blob([out.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeFileName()}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Export the conversation as a clean PDF. We render the markdown answers to
  // plain HTML (headings, lists, tables, bold/italic/code) and hand the document
  // to the browser's own print-to-PDF — no extra dependencies, and tables/Amharic
  // render natively. Opens a print view; the user picks "Save as PDF".
  const exportPdf = () => {
    const real = exportableTurns();
    if (real.length === 0) return;
    const title = activeThread?.title ?? "Conversation";

    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const inlineMd = (t: string) =>
      esc(
        t
          .replace(/\$\\rightarrow\$/g, "→")
          .replace(/\$\\leftarrow\$/g, "←")
          .replace(/\$\\to\$/g, "→"),
      )
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
        .replace(/_([^_\n]+)_/g, "<em>$1</em>");
    const splitRow = (line: string) => {
      let s = line.trim();
      if (s.startsWith("|")) s = s.slice(1);
      if (s.endsWith("|")) s = s.slice(0, -1);
      return s.split("|").map((c) => c.trim());
    };
    const isSep = (line: string) =>
      line.includes("-") && /^\s*\|?[\s:|-]+$/.test(line);

    const mdToHtml = (md: string) => {
      const lines = md.replace(/\r/g, "").split("\n");
      const html: string[] = [];
      let i = 0;
      const n = lines.length;
      const blockStart = (l: string, k: number) =>
        /^\s*(#{1,6}\s|[-*+]\s|\d+\.\s|>|```)/.test(l) ||
        (l.includes("|") && k + 1 < n && isSep(lines[k + 1]));
      while (i < n) {
        const line = lines[i];
        if (!line.trim()) { i++; continue; }
        if (line.trim().startsWith("```")) {
          const code: string[] = [];
          i++;
          while (i < n && !lines[i].trim().startsWith("```")) { code.push(lines[i]); i++; }
          i++;
          html.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
          continue;
        }
        if (line.includes("|") && i + 1 < n && isSep(lines[i + 1])) {
          const headers = splitRow(line);
          i += 2;
          const rows: string[][] = [];
          while (i < n && lines[i].includes("|") && lines[i].trim()) { rows.push(splitRow(lines[i])); i++; }
          const thead = `<thead><tr>${headers.map((h) => `<th>${inlineMd(h)}</th>`).join("")}</tr></thead>`;
          const tbody = `<tbody>${rows
            .map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c)}</td>`).join("")}</tr>`)
            .join("")}</tbody>`;
          html.push(`<table>${thead}${tbody}</table>`);
          continue;
        }
        const h = /^(#{1,6})\s+(.*)$/.exec(line);
        if (h) { html.push(`<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`); i++; continue; }
        if (/^\s*(\*{3,}|-{3,}|_{3,})\s*$/.test(line)) { html.push("<hr>"); i++; continue; }
        if (/^\s*>\s?/.test(line)) {
          const q: string[] = [];
          while (i < n && /^\s*>\s?/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, "")); i++; }
          html.push(`<blockquote>${inlineMd(q.join(" "))}</blockquote>`);
          continue;
        }
        if (/^\s*[-*+]\s+/.test(line)) {
          const items: string[] = [];
          while (i < n && /^\s*[-*+]\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*[-*+]\s+/, "")); i++; }
          html.push(`<ul>${items.map((it) => `<li>${inlineMd(it)}</li>`).join("")}</ul>`);
          continue;
        }
        if (/^\s*\d+\.\s+/.test(line)) {
          const items: string[] = [];
          while (i < n && /^\s*\d+\.\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*\d+\.\s+/, "")); i++; }
          html.push(`<ol>${items.map((it) => `<li>${inlineMd(it)}</li>`).join("")}</ol>`);
          continue;
        }
        const para: string[] = [];
        while (i < n && lines[i].trim() && !blockStart(lines[i], i)) { para.push(lines[i]); i++; }
        html.push(`<p>${inlineMd(para.join(" "))}</p>`);
      }
      return html.join("\n");
    };

    const body = real
      .map((m) => {
        const who = m.role === "user" ? "You" : "MindVault";
        const cls = m.role === "user" ? "user" : "bot";
        let s = `<section class="turn ${cls}"><div class="who">${who}</div><div class="content">${mdToHtml(m.content)}</div>`;
        if (m.role !== "user" && m.sources && m.sources.length > 0) {
          const names = m.sources
            .map((src) => esc(src.name) + (src.references ? ` (${src.references})` : ""))
            .join(", ");
          s += `<div class="sources"><span>Sources:</span> ${names}</div>`;
        }
        return s + "</section>";
      })
      .join("\n");

    const css = `
      *{box-sizing:border-box}
      body{font:14px/1.6 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1a1a1a;max-width:780px;margin:0 auto;padding:32px 28px}
      h1.doc{font-size:22px;margin:0 0 4px}
      .meta{color:#666;font-size:12px;margin:0 0 26px}
      .turn{margin:0 0 22px;page-break-inside:avoid}
      .who{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#9a7b30;margin:0 0 6px}
      .turn.user .who{color:#555}
      .content h1,.content h2,.content h3,.content h4,.content h5,.content h6{font-weight:700;line-height:1.3;margin:14px 0 6px}
      .content h1{font-size:17px}.content h2{font-size:16px}.content h3{font-size:14.5px}.content h4{font-size:13px}
      .content p{margin:6px 0}
      .content ul,.content ol{margin:6px 0 6px 22px;padding:0}
      .content li{margin:3px 0}
      .content code{background:#f1f1f1;border-radius:3px;padding:1px 4px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.88em}
      .content pre{background:#f6f8fa;border-radius:6px;padding:12px;overflow:auto;page-break-inside:avoid}
      .content pre code{background:none;padding:0}
      .content blockquote{margin:8px 0;padding:4px 12px;border-left:3px solid #ddd;color:#555}
      .content table{border-collapse:collapse;width:100%;margin:10px 0;font-size:12.5px;page-break-inside:avoid}
      .content th,.content td{border:1px solid #ddd;padding:6px 9px;text-align:left;vertical-align:top}
      .content th{background:#f5f5f5;font-weight:700}
      .sources{font-size:11.5px;color:#777;margin:8px 0 0}
      .sources span{font-weight:700;color:#555}
      @page{margin:18mm 16mm}
      @media print{body{padding:0;max-width:none}}
    `;
    const docHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body><h1 class="doc">${esc(title)}</h1><div class="meta">MindVault · ${esc(activeWorkspace?.name ?? "")} · ${new Date().toLocaleString()}</div>${body}<script>window.onload=function(){window.focus();window.print();};window.onafterprint=function(){window.close();};<\/script></body></html>`;

    const win = window.open("", "_blank");
    if (win) {
      win.document.open();
      win.document.write(docHtml);
      win.document.close();
      return;
    }
    // Popup blocked → fall back to downloading a self-contained HTML file the
    // user can open and print (Ctrl/Cmd-P → Save as PDF).
    const blob = new Blob([docHtml], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeFileName()}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {messages.some((m) => m.content && !m.streaming) && (
        <div className="shrink-0 flex items-center justify-between gap-3 border-b border-border/60 px-6 py-2">
          <span className="text-xs text-muted-foreground truncate">{activeThread?.title}</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title="Export this conversation"
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-muted-foreground hover:text-foreground hover:bg-surface-hover transition-colors shrink-0"
              >
                <Download className="h-3.5 w-3.5" /> Export
                <ChevronDown className="h-3 w-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={exportConversation} className="gap-2 text-sm">
                <FileText className="h-3.5 w-3.5" /> Markdown (.md)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={exportPdf} className="gap-2 text-sm">
                <FileText className="h-3.5 w-3.5" /> PDF (clean)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      {/* `key` is the thread-switch boundary — see ChatTranscript comment. */}
      <ChatTranscript
        key={activeThreadId ?? "no-thread"}
        messages={messages}
        onPickSuggestion={(s) => void submit(s)}
        onRegenerate={() => void regenerateLast()}
        onEdit={(i, text) => void editMessage(i, text)}
        isStreaming={isStreaming}
        onOpenDocument={setOpenDoc}
      />

      {/* Composer — pinned at the bottom in normal flow, so it never overlaps
          the transcript. A soft fade rises from it into the scroll area. */}
      <div className="shrink-0 relative">
        <div className="pointer-events-none absolute -top-8 left-0 right-0 h-8 bg-gradient-to-t from-background to-transparent" />
        <div className="max-w-3xl mx-auto w-full px-6 pb-5 pt-1">
          <form
            onSubmit={onSubmit}
            onDragEnter={onDragEnter}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            className={cn(
              "glass relative rounded-2xl border shadow-elegant transition-all",
              dragActive
                ? "border-dashed border-primary"
                : "border-border focus-within:border-foreground/30",
            )}
          >
            {dragActive && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary/5 backdrop-blur-[1px]">
                <div className="flex items-center gap-2 text-sm font-medium text-primary">
                  <Paperclip className="h-4 w-4" />
                  Drop files to attach
                </div>
              </div>
            )}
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
            <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-1 min-w-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPT_EXTENSIONS}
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
                {isAdmin && (
                <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground min-w-0 max-w-[180px]" title={`Model: ${modelLabel ?? "—"} — tap to switch provider`}>
                      <Cpu className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{modelLabel ?? "Model"}</span>
                      <ChevronDown className="h-3 w-3 shrink-0" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    {llmChoices.length === 0 && (
                      <DropdownMenuItem disabled>No providers configured</DropdownMenuItem>
                    )}
                    {llmChoices.map((p) => (
                      <DropdownMenuItem
                        key={p.value}
                        onClick={() => switchLlmProvider(p.value)}
                        className="flex items-center justify-between gap-3"
                      >
                        <span className="flex items-center gap-1.5">
                          {activeLlm === p.value && <Check className="h-3.5 w-3.5 text-primary" />}
                          <span className={activeLlm === p.value ? "font-medium" : ""}>{p.label}</span>
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground truncate max-w-[110px]">{p.model || "—"}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground shrink-0" title="Switch the transcription engine for audio/video uploads">
                      <Mic className="h-3.5 w-3.5 shrink-0" />
                      {activeT ? activeT.charAt(0) + activeT.slice(1).toLowerCase() : "Transcribe"}
                      <ChevronDown className="h-3 w-3 shrink-0" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    {tChoices.map((p) => (
                      <DropdownMenuItem
                        key={p.value}
                        onClick={() => switchTranscription(p.value)}
                        className="flex items-center gap-1.5"
                      >
                        {activeT === p.value && <Check className="h-3.5 w-3.5 text-primary" />}
                        <span className={activeT === p.value ? "font-medium" : ""}>{p.label}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                </>
                )}
              </div>
              {isStreaming ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => stopStreaming()}
                  title="Stop generating"
                  className="h-8 w-8 p-0 bg-foreground/90 text-background hover:bg-foreground shrink-0"
                >
                  <Square className="h-3 w-3 fill-current" />
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="sm"
                  disabled={(!input.trim() && staged.length === 0) || !activeThreadId}
                  className="h-8 w-8 p-0 bg-primary text-primary-foreground hover:opacity-90 transition-opacity disabled:bg-surface-hover disabled:text-muted-foreground/50 disabled:border disabled:border-border disabled:opacity-100 shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </form>
          <div className="text-center text-[10px] uppercase tracking-[0.18em] text-muted-foreground/60 mt-2">
            Grounded in your vault
          </div>
        </div>
      </div>

      <DocReader doc={openDoc} onClose={() => setOpenDoc(null)} />
    </div>
  );
}

