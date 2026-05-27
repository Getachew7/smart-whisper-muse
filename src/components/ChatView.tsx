import { useEffect, useRef, useState, FormEvent } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown, Send, Paperclip, Cpu, Sparkles, FileText, FileAudio, FileVideo, Square } from "lucide-react";
import { useMindvault, ChatMessage, FileKind } from "@/context/MindvaultContext";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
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
  return FileText;
}

function MessageBlock({ msg }: { msg: ChatMessage }) {
  if (msg.role === "user") {
    return (
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex justify-end"
      >
        <div className="max-w-[78%] rounded-2xl rounded-tr-md bg-primary text-primary-foreground px-4 py-2.5 text-[15px] shadow-elegant">
          {msg.content}
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex gap-3 items-start"
    >
      <div className="h-8 w-8 rounded-lg bg-gradient-violet shadow-glow flex items-center justify-center shrink-0 mt-1">
        <Sparkles className="h-4 w-4 text-primary-foreground" />
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        {msg.thinking && (
          <Accordion type="single" collapsible className="w-full">
            <AccordionItem value="thinking" className="border border-border rounded-xl bg-surface/40 px-3">
              <AccordionTrigger className="text-xs uppercase tracking-[0.16em] text-muted-foreground hover:no-underline py-2.5">
                <span className="flex items-center gap-2">
                  <Cpu className="h-3.5 w-3.5 text-primary" />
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

        <div className="text-[15px] leading-relaxed whitespace-pre-wrap text-foreground">
          {msg.content}
          {msg.streaming && (
            <motion.span
              animate={{ opacity: [0.2, 1, 0.2] }}
              transition={{ duration: 1.2, repeat: Infinity }}
              className="inline-block w-1.5 h-4 bg-primary ml-0.5 align-middle rounded-sm"
            />
          )}
        </div>

        {msg.sources && msg.sources.length > 0 && !msg.streaming && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="flex flex-wrap gap-1.5 pt-1"
          >
            <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground self-center mr-1">Sources</span>
            {msg.sources.map((s) => {
              const Icon = sourceIcon(s.kind);
              return (
                <button
                  key={s.id}
                  className="group flex items-center gap-1.5 rounded-full border border-border bg-surface hover:bg-surface-hover hover:border-primary/50 transition-all px-2.5 py-1 text-[11.5px]"
                >
                  <Icon className="h-3 w-3 text-primary" />
                  <span className="truncate max-w-[200px]">{s.name}</span>
                </button>
              );
            })}
          </motion.div>
        )}
      </div>
    </motion.div>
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
        <div className="absolute inset-0 bg-gradient-violet blur-3xl opacity-30 rounded-full" />
        <div className="relative h-16 w-16 rounded-2xl bg-gradient-violet shadow-glow flex items-center justify-center">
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
}: {
  messages: ChatMessage[];
  onPickSuggestion: (s: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  return (
    <div ref={scrollRef} className="flex-1 overflow-y-auto">
      <div className="max-w-3xl mx-auto px-6 py-8 pb-44">
        {messages.length === 0 ? (
          <div className="min-h-[60vh]">
            <EmptyChat onPick={onPickSuggestion} />
          </div>
        ) : (
          <div className="space-y-8">
            <AnimatePresence initial={false}>
              {messages.map((m) => (
                <MessageBlock key={m.id} msg={m} />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
}

export function ChatView() {
  const { messages, sendMessage, isStreaming, activeThread, activeThreadId } = useMindvault();
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [isStreaming, activeThreadId]);

  const submit = async (text: string) => {
    if (!text.trim() || isStreaming || !activeThreadId) return;
    setInput("");
    await sendMessage(text);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(input);
  };

  return (
    <div className="flex flex-col h-full relative">
      {/* Thread title strip — quiet, just enough to confirm context */}
      {activeThread && (
        <div className="border-b border-border/60 px-6 py-3 backdrop-blur-sm bg-background/40">
          <div className="max-w-3xl mx-auto flex items-center gap-2">
            <MessageDot />
            <span className="text-sm font-medium truncate">{activeThread.title}</span>
            <span className="text-[11px] text-muted-foreground ml-auto tabular-nums">
              {activeThread.messages.length} {activeThread.messages.length === 1 ? "message" : "messages"}
            </span>
          </div>
        </div>
      )}

      {/* `key` is the thread-switch boundary — see ChatTranscript comment. */}
      <ChatTranscript
        key={activeThreadId ?? "no-thread"}
        messages={messages}
        onPickSuggestion={(s) => void submit(s)}
      />

      {/* Floating composer */}
      <div className="absolute bottom-0 left-0 right-0 pointer-events-none">
        <div className="max-w-3xl mx-auto px-6 pb-6 pointer-events-auto">
          <form
            onSubmit={onSubmit}
            className={cn(
              "glass rounded-2xl border border-border shadow-elegant transition-all",
              "focus-within:border-primary/60 focus-within:shadow-glow",
            )}
          >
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
                activeThread
                  ? `Ask in ${activeThread.title}…`
                  : "Ask anything about your knowledge…"
              }
              className="w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[15px] placeholder:text-muted-foreground/70 outline-none max-h-40"
              style={{ minHeight: 44 }}
            />
            <div className="flex items-center justify-between px-2.5 pb-2.5 pt-1">
              <div className="flex items-center gap-1">
                <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground">
                  <Paperclip className="h-3.5 w-3.5" />
                  Attach
                </Button>
                <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground">
                  <Cpu className="h-3.5 w-3.5" />
                  Gemma 4 · 31B
                  <ChevronDown className="h-3 w-3" />
                </Button>
              </div>
              <Button
                type="submit"
                size="sm"
                disabled={!input.trim() || isStreaming || !activeThreadId}
                className="h-8 w-8 p-0 bg-gradient-violet hover:opacity-90 shadow-glow"
              >
                {isStreaming ? <Square className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
              </Button>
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

// Small green dot — visual "live thread" indicator next to the title.
function MessageDot() {
  return (
    <span className="relative flex h-2 w-2">
      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-60" />
      <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
    </span>
  );
}
