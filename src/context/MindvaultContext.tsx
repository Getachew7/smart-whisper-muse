import { createContext, useContext, useState, useCallback, useMemo, ReactNode } from "react";

// ============================================================================
// TYPES — wire these to your Python backend / WebSocket layer
// ============================================================================

export type FileKind = "pdf" | "text" | "audio" | "video";
export type UploadStatus = "queued" | "transcribing" | "vectorizing" | "success" | "error";

export interface UploadItem {
  id: string;
  name: string;
  size: number;
  kind: FileKind;
  status: UploadStatus;
  progress: number;
}

export interface Document {
  id: string;
  name: string;
  kind: FileKind;
  category: string;
  summary: string;
  addedAt: number; // epoch ms
  size: number;
}

export interface SourceRef {
  id: string;
  name: string;
  kind: FileKind;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  thinking?: string;
  sources?: SourceRef[];
  streaming?: boolean;
  createdAt: number;
}

export interface Workspace {
  id: string;
  name: string;
  emoji: string;
}

/**
 * Each chat thread carries its own isolated message history. The `id` doubles
 * as the `thread_id` payload sent to the backend so RAG retrieval can be
 * partitioned via Chroma's `where={"thread_id": ...}` metadata filter.
 */
export interface Thread {
  id: string;
  title: string;
  workspaceId: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

// ============================================================================
// SEED DATA — mock content for an instantly-interactive experience
// ============================================================================

const SEED_DOCS: Document[] = [
  {
    id: "d1",
    name: "Q3_Finance_Report.pdf",
    kind: "pdf",
    category: "Finance",
    summary: "Revenue up 24% QoQ. EBITDA margin expanded to 31%. Key drivers: enterprise expansion and price optimization.",
    addedAt: Date.now() - 1000 * 60 * 60 * 2,
    size: 2_400_000,
  },
  {
    id: "d2",
    name: "Zoom_Meeting_Transcript.txt",
    kind: "audio",
    category: "Meeting Notes",
    summary: "Roadmap sync with design + eng. Decisions: ship v2 ingestion pipeline, defer multi-tenant to Q1.",
    addedAt: Date.now() - 1000 * 60 * 60 * 26,
    size: 84_000,
  },
  {
    id: "d3",
    name: "Product_Strategy_2026.pdf",
    kind: "pdf",
    category: "Strategy",
    summary: "Three-horizon plan emphasizing local-first AI, privacy guarantees, and vertical knowledge agents.",
    addedAt: Date.now() - 1000 * 60 * 60 * 50,
    size: 1_120_000,
  },
  {
    id: "d4",
    name: "Tax_Filing_2024.pdf",
    kind: "pdf",
    category: "Personal",
    summary: "Federal + state filings. Includes itemized deductions and home-office calculations.",
    addedAt: Date.now() - 1000 * 60 * 60 * 24 * 4,
    size: 980_000,
  },
  {
    id: "d5",
    name: "Customer_Interview_Acme.mp3",
    kind: "audio",
    category: "Research",
    summary: "Founder pain point: data scattered across Notion, Drive, Slack. Wants single source of truth.",
    addedAt: Date.now() - 1000 * 60 * 60 * 24 * 6,
    size: 14_300_000,
  },
  {
    id: "d6",
    name: "Engineering_RFC_Vector_Store.md",
    kind: "text",
    category: "Engineering",
    summary: "Comparison of Chroma, Qdrant, and pgvector. Recommends Chroma for local-first deployments.",
    addedAt: Date.now() - 1000 * 60 * 60 * 24 * 9,
    size: 22_000,
  },
];

const SEED_WORKSPACES: Workspace[] = [
  { id: "w1", name: "Personal Brain", emoji: "🧠" },
  { id: "w2", name: "Work Projects", emoji: "💼" },
  { id: "w3", name: "Research Lab", emoji: "🔬" },
];

const uid = () => Math.random().toString(36).slice(2, 10);

function makeThread(workspaceId: string, title = "New Conversation..."): Thread {
  const now = Date.now();
  return {
    id: uid(),
    title,
    workspaceId,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

// ============================================================================
// CONTEXT
// ============================================================================

interface MindvaultState {
  workspaces: Workspace[];
  activeWorkspace: Workspace;
  setActiveWorkspace: (w: Workspace) => void;

  documents: Document[];
  uploads: UploadItem[];
  enqueueFiles: (files: File[]) => void;

  // Thread management
  threads: Thread[];                              // all threads across workspaces
  workspaceThreads: Thread[];                     // threads scoped to active workspace (sorted recent-first)
  activeThread: Thread | null;
  activeThreadId: string | null;
  setActiveThread: (id: string) => void;
  createThread: (title?: string) => Thread;       // creates in active workspace, activates it
  renameThread: (id: string, title: string) => void;
  deleteThread: (id: string) => void;

  // Active-thread surface — ChatView reads these without knowing about threads
  messages: ChatMessage[];
  sendMessage: (text: string) => Promise<void>;
  clearChat: () => void;
  isStreaming: boolean;

  storageUsedMb: number;
  storageQuotaMb: number;
}

const MindvaultContext = createContext<MindvaultState | null>(null);

export function useMindvault() {
  const ctx = useContext(MindvaultContext);
  if (!ctx) throw new Error("useMindvault must be used inside MindvaultProvider");
  return ctx;
}

function kindFromName(name: string): FileKind {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["mp3", "wav", "m4a"].includes(ext)) return "audio";
  if (["mp4", "mov", "webm"].includes(ext)) return "video";
  if (["pdf"].includes(ext)) return "pdf";
  return "text";
}

function categoryFor(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("finance") || n.includes("tax")) return "Finance";
  if (n.includes("meeting") || n.includes("zoom") || n.includes("call")) return "Meeting Notes";
  if (n.includes("strategy") || n.includes("plan")) return "Strategy";
  if (n.includes("rfc") || n.includes("eng")) return "Engineering";
  if (n.includes("interview") || n.includes("research")) return "Research";
  return "General";
}

export function MindvaultProvider({ children }: { children: ReactNode }) {
  const [workspaces] = useState<Workspace[]>(SEED_WORKSPACES);
  const [activeWorkspace, setActiveWorkspace] = useState<Workspace>(SEED_WORKSPACES[0]);
  const [documents, setDocuments] = useState<Document[]>(SEED_DOCS);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  // Seed one empty thread per workspace so the chat view never opens to a
  // "no thread selected" state on first run.
  const [threads, setThreads] = useState<Thread[]>(() =>
    SEED_WORKSPACES.map((w) => makeThread(w.id, "New Conversation...")),
  );
  const [activeThreadId, setActiveThreadId] = useState<string | null>(
    () => threads[0]?.id ?? null,
  );

  // -------- Thread management ---------------------------------------------
  const workspaceThreads = useMemo(
    () =>
      threads
        .filter((t) => t.workspaceId === activeWorkspace.id)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [threads, activeWorkspace.id],
  );

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId],
  );

  // Switching workspace must also switch the active thread to one belonging
  // to that workspace; otherwise the chat view would render a thread the
  // sidebar can't even see.
  const handleSetActiveWorkspace = useCallback(
    (w: Workspace) => {
      setActiveWorkspace(w);
      setActiveThreadId((current) => {
        const currentThread = threads.find((t) => t.id === current);
        if (currentThread && currentThread.workspaceId === w.id) return current;
        const firstInWorkspace = threads.find((t) => t.workspaceId === w.id);
        return firstInWorkspace?.id ?? null;
      });
    },
    [threads],
  );

  const createThread = useCallback(
    (title = "New Conversation...") => {
      const t = makeThread(activeWorkspace.id, title);
      setThreads((prev) => [t, ...prev]);
      setActiveThreadId(t.id);
      return t;
    },
    [activeWorkspace.id],
  );

  const renameThread = useCallback((id: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    setThreads((prev) =>
      prev.map((t) => (t.id === id ? { ...t, title: trimmed, updatedAt: Date.now() } : t)),
    );
  }, []);

  const deleteThread = useCallback(
    (id: string) => {
      setThreads((prev) => {
        const remaining = prev.filter((t) => t.id !== id);

        // If we just deleted the active thread, fall back to the most
        // recent remaining thread in the same workspace. If there are
        // none, create a fresh empty one so the UI never enters a
        // "nothing selected" dead end.
        if (id === activeThreadId) {
          const fallback = remaining
            .filter((t) => t.workspaceId === activeWorkspace.id)
            .sort((a, b) => b.updatedAt - a.updatedAt)[0];

          if (fallback) {
            setActiveThreadId(fallback.id);
            return remaining;
          }
          const fresh = makeThread(activeWorkspace.id);
          setActiveThreadId(fresh.id);
          return [fresh, ...remaining];
        }
        return remaining;
      });
    },
    [activeThreadId, activeWorkspace.id],
  );

  const setActiveThread = useCallback((id: string) => setActiveThreadId(id), []);

  // -------- Mock ingestion pipeline -----------------------------------------
  // TODO(backend): POST files to /api/upload with `thread_id: activeThreadId`
  // so embeddings are tagged for per-thread RAG retrieval. Stream status via
  // SSE/WebSocket.
  const enqueueFiles = useCallback((files: File[]) => {
    const items: UploadItem[] = files.map((f) => ({
      id: uid(),
      name: f.name,
      size: f.size,
      kind: kindFromName(f.name),
      status: "queued",
      progress: 0,
    }));
    setUploads((prev) => [...items, ...prev]);

    items.forEach((item) => {
      const isAV = item.kind === "audio" || item.kind === "video";
      const stages: { status: UploadStatus; duration: number }[] = isAV
        ? [
            { status: "transcribing", duration: 2200 },
            { status: "vectorizing", duration: 1600 },
            { status: "success", duration: 0 },
          ]
        : [
            { status: "vectorizing", duration: 1800 },
            { status: "success", duration: 0 },
          ];

      let elapsed = 0;
      stages.forEach((stage, idx) => {
        setTimeout(() => {
          setUploads((prev) =>
            prev.map((u) => (u.id === item.id ? { ...u, status: stage.status, progress: ((idx + 1) / stages.length) * 100 } : u)),
          );
          if (stage.status === "success") {
            setDocuments((prev) => [
              {
                id: uid(),
                name: item.name,
                kind: item.kind,
                category: categoryFor(item.name),
                summary: "Just ingested — summary generating in background.",
                addedAt: Date.now(),
                size: item.size,
              },
              ...prev,
            ]);
            // Auto-clear successful uploads after a short delay
            setTimeout(() => {
              setUploads((prev) => prev.filter((u) => u.id !== item.id));
            }, 2500);
          }
        }, elapsed);
        elapsed += stage.duration;
      });
    });
  }, []);

  // -------- Mock streaming chat ---------------------------------------------
  // TODO(backend): POST { thread_id: activeThreadId, message } to /api/chat.
  // Stream SSE events `sources` / `token` / `done` and append into the
  // matching thread's `messages` array.
  const sendMessage = useCallback(
    async (text: string) => {
      const threadId = activeThreadId;
      if (!threadId) return;

      const userMsg: ChatMessage = {
        id: uid(),
        role: "user",
        content: text,
        createdAt: Date.now(),
      };

      // Pick 2-3 random docs as mock sources
      const pool = documents.slice(0, Math.min(documents.length, 6));
      const sources: SourceRef[] = pool
        .sort(() => Math.random() - 0.5)
        .slice(0, Math.min(3, pool.length))
        .map((d) => ({ id: d.id, name: d.name, kind: d.kind }));

      const assistantId = uid();
      const fullReply =
        documents.length === 0
          ? "I don't have any documents yet in your knowledge base. Drop a few PDFs, transcripts, or notes into the ingestion vault and I'll be able to ground my answers in them."
          : `Based on the sources I retrieved, here's what stands out:\n\n• ${pool[0]?.summary ?? "Insights pending."}\n\n• ${pool[1]?.summary ?? ""}\n\nIf you'd like, I can dive deeper into any of these threads or cross-reference them against your meeting notes.`;
      const thinking = `1. Parsing query → identified intent: ${text.slice(0, 60)}...\n2. Retrieving top-k chunks from Chroma (k=4, where thread_id="${threadId}")\n3. Re-ranking by semantic similarity\n4. Ranked sources: ${sources.map((s) => s.name).join(", ")}\n5. Synthesizing grounded response with citations`;

      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        thinking,
        sources: documents.length === 0 ? [] : sources,
        streaming: true,
        createdAt: Date.now(),
      };

      // Helper: mutate only the thread we're streaming into. Captured by ID
      // so the closure is stable even if the user switches threads mid-stream.
      const patchThread = (mut: (t: Thread) => Thread) =>
        setThreads((prev) => prev.map((t) => (t.id === threadId ? mut(t) : t)));

      // Auto-title from the first user message — only if the user hasn't
      // renamed it already.
      patchThread((t) => {
        const isDefault = t.title === "New Conversation..." && t.messages.length === 0;
        const nextTitle = isDefault ? text.slice(0, 48).trim() || t.title : t.title;
        return {
          ...t,
          title: nextTitle,
          messages: [...t.messages, userMsg, assistantMsg],
          updatedAt: Date.now(),
        };
      });
      setIsStreaming(true);

      // Token-by-token stream simulation
      const tokens = fullReply.split(/(\s+)/);
      let i = 0;
      await new Promise<void>((resolve) => {
        const tick = () => {
          i += 1;
          patchThread((t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantId ? { ...m, content: tokens.slice(0, i).join("") } : m,
            ),
          }));
          if (i < tokens.length) {
            setTimeout(tick, 18 + Math.random() * 30);
          } else {
            patchThread((t) => ({
              ...t,
              updatedAt: Date.now(),
              messages: t.messages.map((m) =>
                m.id === assistantId ? { ...m, streaming: false } : m,
              ),
            }));
            setIsStreaming(false);
            resolve();
          }
        };
        setTimeout(tick, 400);
      });
    },
    [activeThreadId, documents],
  );

  const clearChat = useCallback(() => {
    if (!activeThreadId) return;
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThreadId ? { ...t, messages: [], updatedAt: Date.now() } : t,
      ),
    );
  }, [activeThreadId]);

  // Derived: the active thread's messages. ChatView keeps using `messages`
  // and stays oblivious to thread plumbing.
  const messages = activeThread?.messages ?? [];

  const storageUsedMb = documents.reduce((s, d) => s + d.size, 0) / 1_000_000;
  const storageQuotaMb = 1024; // 1 GB mock

  return (
    <MindvaultContext.Provider
      value={{
        workspaces,
        activeWorkspace,
        setActiveWorkspace: handleSetActiveWorkspace,
        documents,
        uploads,
        enqueueFiles,
        threads,
        workspaceThreads,
        activeThread,
        activeThreadId,
        setActiveThread,
        createThread,
        renameThread,
        deleteThread,
        messages,
        sendMessage,
        clearChat,
        isStreaming,
        storageUsedMb,
        storageQuotaMb,
      }}
    >
      {children}
    </MindvaultContext.Provider>
  );
}
