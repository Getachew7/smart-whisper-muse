import {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  useEffect,
  useRef,
  ReactNode,
} from "react";

import { useAccount } from "@/components/AccountGate";
import * as api from "@/lib/api/mindvault";
import { toast } from "sonner";
import { UNREACHABLE, useBackAgain } from "@/lib/connection";
import { titleOf } from "@/lib/title";

// ============================================================================
// TYPES — unchanged public shapes. Components depend on these.
// ============================================================================

export type FileKind = "pdf" | "text" | "audio" | "video" | "image";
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
  folder?: string | null; // user-assigned Vault folder; null/undefined = unfiled
  addedAt: number; // epoch ms
  size: number;
  status: string; // raw backend ingest status: queued|transcribing|vectorizing|ready|error
  chunkCount: number; // indexed passages; 0 = nothing embedded (failed or empty)
  problem: string | null; // why it could not be read, or that its text was lost
  hasOriginal: boolean; // the file itself is kept, so it can be read again
}

/** Answers can't use this document: reading it failed, or none of its text is stored. */
export const isBroken = (d: Pick<Document, "status" | "chunkCount">): boolean =>
  d.status === "error" || (d.status === "ready" && d.chunkCount === 0);

const toDocument = (d: api.ApiDocument): Document => ({
  id: d.id,
  name: d.name,
  kind: d.kind,
  category: d.category,
  folder: d.folder,
  summary: d.summary,
  addedAt: d.addedAt,
  size: d.size,
  status: d.status,
  chunkCount: d.chunkCount,
  problem: d.problem,
  hasOriginal: d.hasOriginal,
});

export interface SourceChunk {
  text: string;
  score?: number | null;
  chunkIndex?: number | null;
}

export interface SourceRef {
  id: string;
  name: string;
  kind: FileKind;
  references?: number;
  readInFull?: boolean;
  /** Does it support the answer? false: it was only searched. Missing: can't be told. */
  used?: boolean;
  chunks?: SourceChunk[];
}

export interface AgentStep {
  tool: string;
  args?: Record<string, unknown>;
  result?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  thinking?: string;
  sources?: SourceRef[];
  steps?: AgentStep[];
  synthStage?: string;
  provenance?: { claims: api.ProvenanceClaim[]; summary: api.ProvenanceSummary };
  streaming?: boolean;
  attachments?: string[];
  createdAt: number;
}

export interface Workspace {
  id: string;
  name: string;
  emoji: string;
  starred: boolean;
  /** "owner" may rename, share and delete it. */
  myRole: api.MemberRole;
}

export interface Thread {
  id: string;
  title: string;
  workspaceId: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
  starred: boolean;
}

// ============================================================================
// CONTEXT
// ============================================================================

interface MindvaultState {
  workspaces: Workspace[];
  activeWorkspace: Workspace;
  setActiveWorkspace: (w: Workspace) => void;
  createWorkspace: (name: string) => void;
  deleteWorkspace: (id: string) => void;
  toggleWorkspaceStar: (id: string) => void;

  documents: Document[];
  uploads: UploadItem[];
  enqueueFiles: (files: File[]) => void;
  deleteDocument: (id: string) => void;
  /** Read a document again, from the kept file or from `file`. */
  repairDocument: (id: string, file?: File) => Promise<boolean>;
  /** The same for several, one after the other, so the AI model's limits are not hit. */
  readAgain: (ids: string[]) => Promise<void>;
  refreshDocuments: () => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  moveDocument: (id: string, folder: string | null) => void;
  moveDocuments: (ids: string[], folder: string | null) => void;
  deleteDocuments: (ids: string[]) => void;

  // Thread management
  threads: Thread[];
  workspaceThreads: Thread[];
  activeThread: Thread | null;
  activeThreadId: string | null;
  setActiveThread: (id: string) => void;
  createThread: (title?: string) => void;
  renameThread: (id: string, title: string) => void;
  deleteThread: (id: string) => void;
  toggleThreadStar: (id: string) => void;

  // Active-thread surface — ChatView reads these
  messages: ChatMessage[];
  sendMessage: (text: string, agentic?: boolean, deepSynthesis?: boolean, inlineAttachments?: api.InlineAttachment[]) => Promise<void>;
  regenerateLast: () => Promise<void>;
  editMessage: (index: number, newText: string) => Promise<void>;
  clearChat: () => void;
  isStreaming: boolean;
  stopStreaming: () => void;

  /** Bytes of the documents in this workspace. */
  storageUsed: number;

  // Connection state (new — used by the optional error banner; safe to ignore)
  backendError: string | null;
}

const MindvaultContext = createContext<MindvaultState | null>(null);

export function useMindvault() {
  const ctx = useContext(MindvaultContext);
  if (!ctx) throw new Error("useMindvault must be used inside MindvaultProvider");
  return ctx;
}

const uid = () => Math.random().toString(36).slice(2, 10);

function kindFromName(name: string): FileKind {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["mp3", "wav", "m4a"].includes(ext)) return "audio";
  if (["mp4", "mov", "mkv", "avi"].includes(ext)) return "video";
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "image";
  if (ext === "pdf") return "pdf";
  return "text";
}

// Map a backend upload status to the frontend's UploadStatus vocabulary.
function toUploadStatus(s: string): UploadStatus {
  if (s === "ready") return "success";
  if (s === "transcribing" || s === "vectorizing" || s === "queued" || s === "error") return s;
  return "queued";
}

function statusProgress(s: UploadStatus): number {
  switch (s) {
    case "queued": return 10;
    case "transcribing": return 45;
    case "vectorizing": return 75;
    case "success": return 100;
    case "error": return 100;
  }
}

const PLACEHOLDER_WORKSPACE: Workspace = { id: "", name: "Loading…", emoji: "", starred: false, myRole: "member" };

// Remember the last workspace + thread the user had open, so reopening the app
// lands them back where they left off instead of on the first workspace. Wrapped
// in try/catch since localStorage can throw (private mode / disabled storage).
const LS_WORKSPACE = "mindvault:activeWorkspaceId";
const LS_THREAD = "mindvault:activeThreadId";

function readLS(key: string): string | null {
  if (typeof window === "undefined") return null; // SSR: localStorage doesn't exist
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLS(key: string, value: string | null): void {
  if (typeof window === "undefined") return; // SSR: nothing to persist to
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* storage unavailable — restore just won't persist */
  }
}

export function MindvaultProvider({ children }: { children: ReactNode }) {
  const { user } = useAccount();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  // The workspace on screen NOW, so a slow response for another one can't replace its list.
  const currentWorkspaceRef = useRef<string | null>(null);
  currentWorkspaceRef.current = activeWorkspaceId;
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const streamAbortRef = useRef<AbortController | null>(null);

  const stopStreaming = useCallback(() => {
    streamAbortRef.current?.abort();
  }, []);
  const [backendError, setError] = useState<string | null>(null);
  // Also shown on screen: the backend can refuse things, such as deleting a colleague's file.
  const setBackendError = useCallback((message: string | null) => {
    setError(message);
    if (message && message !== UNREACHABLE) toast.error(message, { id: "backend-error" });     // for that there is ServerBanner
  }, []);

  const activeWorkspace =
    workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? PLACEHOLDER_WORKSPACE;

  // Guard so we only auto-create a default thread once per empty workspace.
  const autoCreatingFor = useRef<Set<string>>(new Set());

  // Restore the last active workspace + thread on the client. localStorage is
  // unavailable during SSR, so this runs in an effect (not a useState initializer):
  // the server/client initial render stays identical (no hydration mismatch) and
  // storage is never touched on the server. The workspace-load effect below
  // validates the restored id and falls back to the first workspace if it's stale.
  useEffect(() => {
    const w = readLS(LS_WORKSPACE);
    const t = readLS(LS_THREAD);
    if (w) setActiveWorkspaceId(w);
    if (t) setActiveThreadId(t);
  }, []);

  // Persist on change — but skip the initial mount run so we don't overwrite the
  // stored value with the null we start from before the restore above lands.
  const persistedWorkspace = useRef(false);
  useEffect(() => {
    if (!persistedWorkspace.current) {
      persistedWorkspace.current = true;
      return;
    }
    writeLS(LS_WORKSPACE, activeWorkspaceId);
  }, [activeWorkspaceId]);
  const persistedThread = useRef(false);
  useEffect(() => {
    if (!persistedThread.current) {
      persistedThread.current = true;
      return;
    }
    writeLS(LS_THREAD, activeThreadId);
  }, [activeThreadId]);

  // -------- Initial load: workspaces -----------------------------------------
  // Also used when what you may open changes: sharing, or a deletion that was refused.
  const refreshWorkspaces = useCallback(async () => {
    try {
      let ws = await api.listWorkspaces();
      // You can be left without any: removed from a shared one, or it was deleted.
      if (ws.length === 0) ws = [await api.createWorkspace({ name: `${user.name}'s workspace` })];
      setBackendError(null);
      setWorkspaces(ws.map(toWorkspace));
      // Keep the current workspace if it still exists; otherwise fall back to first.
      setActiveWorkspaceId((cur) => (cur && ws.some((w) => w.id === cur) ? cur : ws[0].id));
    } catch (e) {
      setBackendError(messageOf(e));
    }
  }, [setBackendError, user.name]);
  const loadedWorkspaces = useRef(false);
  useEffect(() => {
    if (loadedWorkspaces.current) return; // React runs effects twice in development
    loadedWorkspaces.current = true;
    void refreshWorkspaces();
  }, [refreshWorkspaces]);

  const back = useBackAgain();
  useEffect(() => {
    if (back) void refreshWorkspaces();
  }, [back, refreshWorkspaces]);

  // -------- When active workspace changes: load its threads + documents ------
  useEffect(() => {
    if (!activeWorkspaceId) return;
    let cancelled = false;
    (async () => {
      try {
        const [apiThreads, apiDocs] = await Promise.all([
          api.listThreads(activeWorkspaceId),
          api.listDocuments(activeWorkspaceId),
        ]);
        if (cancelled) return;
        setBackendError(null);

        setDocuments(apiDocs.map(toDocument));

        // Merge thread metadata into state, preserving any already-loaded messages.
        setThreads((prev) => {
          const byId = new Map(prev.map((t) => [t.id, t]));
          const merged = apiThreads.map((t) => ({
            id: t.id,
            title: t.title,
            workspaceId: t.workspaceId,
            messages: byId.get(t.id)?.messages ?? [],
            createdAt: t.createdAt,
            updatedAt: t.updatedAt,
            starred: t.starred,
          }));
          // Keep threads from other workspaces too (so switching back is instant).
          const others = prev.filter((t) => t.workspaceId !== activeWorkspaceId);
          return [...merged, ...others];
        });

        if (apiThreads.length === 0) {
          // Auto-create a default thread so chat is immediately usable.
          if (!autoCreatingFor.current.has(activeWorkspaceId)) {
            autoCreatingFor.current.add(activeWorkspaceId);
            const t = await api.createThread(activeWorkspaceId);
            if (cancelled) return;
            setThreads((prev) => [toThread(t), ...prev]);
            setActiveThreadId(t.id);
          }
        } else {
          // Activate the most recent thread in this workspace if none active here.
          setActiveThreadId((cur) => {
            const curInWs = apiThreads.some((t) => t.id === cur);
            return curInWs ? cur : apiThreads[0].id;
          });
        }
      } catch (e) {
        if (!cancelled) setBackendError(messageOf(e));
      }
    })();
    return () => { cancelled = true; };
  }, [activeWorkspaceId, back]);

  // -------- Lazy-load messages when a thread becomes active ------------------
  useEffect(() => {
    if (!activeThreadId) return;
    const t = threads.find((x) => x.id === activeThreadId);
    if (!t || t.messages.length > 0) return; // already have them (or none yet)
    let cancelled = false;
    (async () => {
      try {
        const msgs = await api.listMessages(activeThreadId);
        if (cancelled || msgs.length === 0) return;
        setThreads((prev) =>
          prev.map((x) =>
            x.id === activeThreadId
              ? { ...x, messages: msgs.map(toChatMessage) }
              : x,
          ),
        );
      } catch {
        /* leave empty on failure */
      }
    })();
    return () => { cancelled = true; };
  }, [activeThreadId, threads, back]);

  // -------- Derived ----------------------------------------------------------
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

  // -------- Workspace switching ----------------------------------------------
  const handleSetActiveWorkspace = useCallback((w: Workspace) => {
    setActiveWorkspaceId(w.id);
    setActiveThreadId(null); // the workspace effect will pick/create a thread
  }, []);

  const createWorkspace = useCallback((name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    (async () => {
      try {
        const w = await api.createWorkspace({ name: trimmed });
        setWorkspaces((prev) => [...prev, toWorkspace(w)]);
        // Switch to it; the workspace effect loads its (empty) docs and
        // auto-creates a first thread.
        setActiveWorkspaceId(w.id);
        setActiveThreadId(null);
      } catch (e) {
        setBackendError(messageOf(e));
      }
    })();
  }, []);

  const deleteWorkspace = useCallback(
    (id: string) => {
      // Refuse to delete the last workspace — there must always be one.
      let blocked = false;
      setWorkspaces((prev) => {
        if (prev.length <= 1) {
          blocked = true;
          return prev;
        }
        return prev.filter((w) => w.id !== id);
      });
      if (blocked) {
        setBackendError("You can't delete your only workspace.");
        return;
      }
      // Drop this workspace's threads from local state too.
      setThreads((prev) => prev.filter((t) => t.workspaceId !== id));
      // If we deleted the active one, switch to another.
      setActiveWorkspaceId((cur) => {
        if (cur !== id) return cur;
        const next = workspaces.find((w) => w.id !== id);
        setActiveThreadId(null);
        return next ? next.id : null;
      });
      api.deleteWorkspace(id).catch(async (e) => {
        await refreshWorkspaces();
        setBackendError(messageOf(e));
      });
    },
    [workspaces],
  );

  // -------- Thread management (async internals, void-returning API) ----------
  const createThread = useCallback(
    (title?: string) => {
      const wsId = activeWorkspaceId;
      if (!wsId) return;
      (async () => {
        try {
          const t = await api.createThread(wsId, title);
          setThreads((prev) => [toThread(t), ...prev]);
          setActiveThreadId(t.id);
        } catch (e) {
          setBackendError(messageOf(e));
        }
      })();
    },
    [activeWorkspaceId],
  );

  const renameThread = useCallback((id: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    // Optimistic update, then persist.
    setThreads((prev) =>
      prev.map((t) => (t.id === id ? { ...t, title: trimmed } : t)),
    );
    api.renameThread(id, trimmed).catch((e) => setBackendError(messageOf(e)));
  }, []);

  const toggleThreadStar = useCallback((id: string) => {
    let next = false;
    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        next = !t.starred;
        return { ...t, starred: next };
      }),
    );
    // Persist; on failure revert the optimistic flip so UI matches the server.
    api.setThreadStarred(id, next).catch((e) => {
      setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, starred: !next } : t)));
      setBackendError(messageOf(e));
    });
  }, []);

  const toggleWorkspaceStar = useCallback((id: string) => {
    let next = false;
    setWorkspaces((prev) =>
      prev.map((w) => {
        if (w.id !== id) return w;
        next = !w.starred;
        return { ...w, starred: next };
      }),
    );
    api.setWorkspaceStarred(id, next).catch((e) => {
      setWorkspaces((prev) => prev.map((w) => (w.id === id ? { ...w, starred: !next } : w)));
      setBackendError(messageOf(e));
    });
  }, []);

  const deleteThread = useCallback(
    (id: string) => {
      // Optimistic removal; pick a fallback active thread.
      setThreads((prev) => {
        const remaining = prev.filter((t) => t.id !== id);
        if (id === activeThreadId) {
          const fallback = remaining
            .filter((t) => t.workspaceId === activeWorkspace.id)
            .sort((a, b) => b.updatedAt - a.updatedAt)[0];
          setActiveThreadId(fallback ? fallback.id : null);
        }
        return remaining;
      });
      api.deleteThread(id)
        .then(() => {
          // If the workspace is now empty, the effect won't re-run (workspace
          // id didn't change), so auto-create here if needed.
          setThreads((prev) => {
            const stillHas = prev.some((t) => t.workspaceId === activeWorkspace.id);
            if (!stillHas && activeWorkspace.id) {
              autoCreatingFor.current.delete(activeWorkspace.id);
              createThread();
            }
            return prev;
          });
        })
        .catch((e) => setBackendError(messageOf(e)));
    },
    [activeThreadId, activeWorkspace.id, createThread],
  );

  const setActiveThread = useCallback((id: string) => setActiveThreadId(id), []);

  // -------- Upload pipeline: real upload + status polling --------------------
  const enqueueFiles = useCallback(
    (files: File[]) => {
      const wsId = activeWorkspaceId;
      if (!wsId) return;

      files.forEach((file) => {
        const tempId = uid();
        const kind = kindFromName(file.name);
        setUploads((prev) => [
          { id: tempId, name: file.name, size: file.size, kind, status: "queued", progress: statusProgress("queued") },
          ...prev,
        ]);

        (async () => {
          try {
            const doc = await api.uploadDocument(wsId, file);

            // Tier-2 dedup: the backend skipped a byte-identical file (even if
            // renamed) and handed back the existing document. Let the user know,
            // drop the queue row, and stop — there's nothing to ingest or poll.
            if (doc.duplicateOf) {
              toast.info("Already in your vault", {
                description: `"${file.name}" matches a file you've already added — using the existing copy.`,
              });
              setUploads((prev) => prev.filter((u) => u.id !== tempId));
              return;
            }

            // Swap the temp id for the real document id.
            setUploads((prev) =>
              prev.map((u) =>
                u.id === tempId
                  ? { ...u, id: doc.id, status: toUploadStatus(doc.status), progress: statusProgress(toUploadStatus(doc.status)) }
                  : u,
              ),
            );
            await pollUntilDone(doc.id, (status) => {
              const us = toUploadStatus(status);
              setUploads((prev) =>
                prev.map((u) => (u.id === doc.id ? { ...u, status: us, progress: statusProgress(us) } : u)),
              );
            });

            // Done — refresh the document list for this workspace, then clear the row.
            const fresh = await api.listDocuments(wsId);
            if (currentWorkspaceRef.current === wsId) {
              setDocuments(fresh.map(toDocument));
              const failed = fresh.find((d) => d.id === doc.id && isBroken(d));
              if (failed) {
                toast.error(`Answers can't use ${failed.name}`, { description: failed.problem ?? "It could not be read." });
              }
            }
            setTimeout(() => {
              setUploads((prev) => prev.filter((u) => u.id !== doc.id));
            }, 2500);
          } catch (e) {
            setUploads((prev) =>
              prev.map((u) => (u.id === tempId ? { ...u, status: "error", progress: 100 } : u)),
            );
            setBackendError(messageOf(e));
          }
        })();
      });
    },
    [activeWorkspaceId],
  );

  // -------- Delete a document (removes its chunks from LanceDB too) ----------
  const deleteDocument = useCallback((id: string) => {
    // Optimistic removal from the list.
    setDocuments((prev) => prev.filter((d) => d.id !== id));
    api.deleteDocument(id).catch((e) => {
      setBackendError(messageOf(e));
      void refreshDocumentsRef.current();
    });
  }, [setBackendError]);

  // Refresh the document list for the active workspace (e.g. after an inline
  // attachment is saved to the vault at send time, so it appears without a
  // manual page refresh). Polls briefly since ingest finishes asynchronously.
  const refreshDocumentsRef = useRef<() => Promise<void>>(async () => {});
  const refreshDocuments = useCallback(async () => {
    const wsId = activeWorkspaceId;
    if (!wsId) return;
    try {
      const fresh = await api.listDocuments(wsId);
      if (currentWorkspaceRef.current !== wsId) return;
      setDocuments(fresh.map(toDocument));
    } catch { /* ignore */ }
  }, [activeWorkspaceId]);
  refreshDocumentsRef.current = refreshDocuments;

  const repairDocument = useCallback(async (id: string, file?: File) => {
    try {
      const doc = await api.repairDocument(id, file);
      setDocuments((prev) => prev.map((d) => (d.id === id ? toDocument(doc) : d)));
      return true;
    } catch (e) {
      toast.error("Could not read the file again", { description: messageOf(e) });
      void refreshDocumentsRef.current();
      return false;
    }
  }, []);

  const readAgain = useCallback(async (ids: string[]) => {
    const note = toast.loading("Reading again…");
    let read = 0;
    for (const [i, id] of ids.entries()) {
      if (ids.length > 1) toast.loading(`Reading file ${i + 1} of ${ids.length} again…`, { id: note, description: "Keep this page open until it is done." });
      try {
        if (!(await repairDocument(id))) continue;
        let last = "";
        await pollUntilDone(id, (status) => { last = status; });
        if (last !== "error") read += 1;
      } catch { /* the list shows what is wrong with it */ }
    }
    await refreshDocumentsRef.current();
    const files = (n: number) => (n === 1 ? "1 file" : `${n} files`);
    if (read === ids.length) toast.success(`Read ${files(read)} again`, { id: note, description: undefined });
    else toast.error(`${files(ids.length - read)} could not be read again`, { id: note, description: "The list shows the reason." });
  }, [repairDocument]);

  // While any document here is still being processed, keep the list current. Covers files
  // saved from a chat attachment and uploads already running when the page was refreshed.
  const hasPendingDocuments = documents.some((d) => isInProgress(d.status));
  useEffect(() => {
    if (!hasPendingDocuments) return;
    const timer = setInterval(() => void refreshDocuments(), 4000);
    return () => clearInterval(timer);
  }, [hasPendingDocuments, refreshDocuments]);

  // Move a document into a folder (name) or unfile it (null). Folders are
  // implicit — naming one here creates it; emptying the last doc removes it.
  // Optimistic; re-syncs from the server if the write fails so the grouped
  // view never drifts out of sync.
  const moveDocument = useCallback((id: string, folder: string | null) => {
    const clean = folder && folder.trim() ? folder.trim() : null;
    setDocuments((prev) => prev.map((d) => (d.id === id ? { ...d, folder: clean } : d)));
    api.setDocumentFolder(id, clean).catch((e) => {
      setBackendError(messageOf(e));
      void refreshDocuments();
    });
  }, [refreshDocuments]);

  // Batch-move many documents at once (Vault multi-select). One atomic request;
  // optimistic for every selected id, re-syncs from the server if it fails.
  const moveDocuments = useCallback((ids: string[], folder: string | null) => {
    const clean = folder && folder.trim() ? folder.trim() : null;
    const idSet = new Set(ids);
    setDocuments((prev) => prev.map((d) => (idSet.has(d.id) ? { ...d, folder: clean } : d)));
    api.moveDocuments(ids, clean).catch((e) => {
      setBackendError(messageOf(e));
      void refreshDocuments();
    });
  }, [refreshDocuments]);

  // Batch-delete many documents at once (Vault multi-select). Optimistic removal
  // of all selected; re-syncs from the server if the request fails.
  const deleteDocuments = useCallback((ids: string[]) => {
    const idSet = new Set(ids);
    setDocuments((prev) => prev.filter((d) => !idSet.has(d.id)));
    api.deleteDocuments(ids).catch((e) => {
      setBackendError(messageOf(e));
      void refreshDocuments();
    });
  }, [refreshDocuments]);

  // -------- Chat: real SSE stream --------------------------------------------
  const sendMessage = useCallback(
    async (text: string, agentic: boolean = false, deepSynthesis: boolean = false,
           inlineAttachments: api.InlineAttachment[] = []) => {
      const threadId = activeThreadId;
      if (!threadId) return;

      const userMsg: ChatMessage = {
        id: uid(), role: "user", content: text, createdAt: Date.now(),
        attachments: inlineAttachments.map((a) => a.filename),
      };
      const assistantId = uid();
      const assistantMsg: ChatMessage = {
        id: assistantId, role: "assistant", content: "", thinking: "",
        sources: [], streaming: true, createdAt: Date.now(),
      };

      const patch = (mut: (t: Thread) => Thread) =>
        setThreads((prev) => prev.map((t) => (t.id === threadId ? mut(t) : t)));

      // Auto-title from first user message if still default.
      patch((t) => {
        const isDefault = t.title === "New Conversation..." && t.messages.length === 0;
        return {
          ...t,
          title: isDefault ? titleOf(text) || t.title : t.title,
          messages: [...t.messages, userMsg, assistantMsg],
          updatedAt: Date.now(),
        };
      });
      setIsStreaming(true);
      const ac = new AbortController();
      streamAbortRef.current = ac;

      try {
        for await (const evt of api.streamChat(threadId, text, { signal: ac.signal, agentic, deepSynthesis, inlineAttachments })) {
          if (evt.type === "sources") {
            const sources: SourceRef[] = evt.sources.map((s) => ({ id: s.id, name: s.name, kind: s.kind, references: s.references, readInFull: s.readInFull, used: s.used, chunks: s.chunks }));
            patch((t) => ({
              ...t,
              messages: t.messages.map((m) => (m.id === assistantId ? { ...m, sources } : m)),
            }));
          } else if (evt.type === "synthesis_step") {
            patch((t) => ({
              ...t,
              messages: t.messages.map((m) =>
                m.id === assistantId ? { ...m, synthStage: evt.stage } : m,
              ),
            }));
          } else if (evt.type === "tool_call") {
            patch((t) => ({
              ...t,
              messages: t.messages.map((m) =>
                m.id === assistantId
                  ? { ...m, steps: [...(m.steps ?? []), { tool: evt.tool, args: evt.args }] }
                  : m,
              ),
            }));
          } else if (evt.type === "tool_result") {
            patch((t) => ({
              ...t,
              messages: t.messages.map((m) => {
                if (m.id !== assistantId) return m;
                const steps = [...(m.steps ?? [])];
                // Attach the result to the most recent step for this tool that
                // doesn't yet have one.
                for (let i = steps.length - 1; i >= 0; i--) {
                  if (steps[i].tool === evt.tool && steps[i].result === undefined) {
                    steps[i] = { ...steps[i], result: evt.result };
                    break;
                  }
                }
                return { ...m, steps };
              }),
            }));
          } else if (evt.type === "provenance") {
            patch((t) => ({
              ...t,
              messages: t.messages.map((m) =>
                m.id === assistantId
                  ? { ...m, provenance: { claims: evt.claims, summary: evt.summary } }
                  : m,
              ),
            }));
          } else if (evt.type === "delta" && evt.phase === "thinking") {
            patch((t) => ({
              ...t,
              messages: t.messages.map((m) =>
                m.id === assistantId ? { ...m, thinking: (m.thinking ?? "") + evt.text } : m,
              ),
            }));
          } else if (evt.type === "delta" && evt.phase === "answer") {
            patch((t) => ({
              ...t,
              messages: t.messages.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + evt.text } : m,
              ),
            }));
          } else if (evt.type === "error") {
            patch((t) => ({
              ...t,
              messages: t.messages.map((m) =>
                m.id === assistantId
                  ? { ...m, content: m.content || `⚠️ ${evt.error}`, streaming: false }
                  : m,
              ),
            }));
            setBackendError(evt.error);
          }
        }
      } catch (e) {
        // Aborting the stream (user pressed Stop) is not an error.
        if (!(e instanceof DOMException && e.name === "AbortError")) {
          setBackendError(messageOf(e));
          patch((t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantId ? { ...m, content: m.content || `⚠️ ${messageOf(e)}` } : m,
            ),
          }));
        }
      } finally {
        streamAbortRef.current = null;
        patch((t) => ({
          ...t,
          updatedAt: Date.now(),
          messages: t.messages.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)),
        }));
        setIsStreaming(false);
      }
    },
    [activeThreadId],
  );

  const editMessage = useCallback(
    async (index: number, newText: string) => {
      const threadId = activeThreadId;
      if (!threadId || !newText.trim()) return;

      // Truncate on the backend (drop the edited message and everything after).
      try {
        await api.truncateThreadFrom(threadId, index);
      } catch (e) {
        setBackendError(messageOf(e));
        // Keep local UX consistent even if the server truncate fails.
      }

      // Drop everything from `index` onward locally.
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId ? { ...t, messages: t.messages.slice(0, index), updatedAt: Date.now() } : t,
        ),
      );

      // Re-ask with the edited text as a fresh turn.
      await sendMessage(newText);
    },
    [activeThreadId, sendMessage],
  );

  const clearChat = useCallback(() => {
    if (!activeThreadId) return;
    setThreads((prev) =>
      prev.map((t) => (t.id === activeThreadId ? { ...t, messages: [] } : t)),
    );
  }, [activeThreadId]);

  const regenerateLast = useCallback(async () => {
    const threadId = activeThreadId;
    if (!threadId) return;

    // Read current thread from state (updater gives latest), capture last user prompt.
    let lastUserText = "";
    setThreads((prev) => {
      const t = prev.find((x) => x.id === threadId);
      const lu = t ? [...t.messages].reverse().find((m) => m.role === "user") : undefined;
      lastUserText = lu?.content ?? "";
      return prev;
    });
    if (!lastUserText) return;

    const assistantId = uid();
    const patch = (mut: (t: Thread) => Thread) =>
      setThreads((prev) => prev.map((t) => (t.id === threadId ? mut(t) : t)));

    // Drop trailing assistant message(s), add a fresh streaming one.
    patch((t) => {
      const msgs = [...t.messages];
      while (msgs.length && msgs[msgs.length - 1].role === "assistant") msgs.pop();
      msgs.push({
        id: assistantId, role: "assistant", content: "", thinking: "",
        sources: [], streaming: true, createdAt: Date.now(),
      });
      return { ...t, messages: msgs, updatedAt: Date.now() };
    });
    setIsStreaming(true);
    const ac = new AbortController();
    streamAbortRef.current = ac;

    try {
      for await (const evt of api.streamChat(threadId, lastUserText, { signal: ac.signal })) {
        if (evt.type === "sources") {
          const sources: SourceRef[] = evt.sources.map((s) => ({ id: s.id, name: s.name, kind: s.kind, references: s.references, readInFull: s.readInFull, used: s.used, chunks: s.chunks }));
          patch((t) => ({ ...t, messages: t.messages.map((m) => (m.id === assistantId ? { ...m, sources } : m)) }));
        } else if (evt.type === "delta" && evt.phase === "thinking") {
          patch((t) => ({ ...t, messages: t.messages.map((m) => (m.id === assistantId ? { ...m, thinking: (m.thinking ?? "") + evt.text } : m)) }));
        } else if (evt.type === "delta" && evt.phase === "answer") {
          patch((t) => ({ ...t, messages: t.messages.map((m) => (m.id === assistantId ? { ...m, content: m.content + evt.text } : m)) }));
        } else if (evt.type === "provenance") {
          patch((t) => ({ ...t, messages: t.messages.map((m) => (m.id === assistantId ? { ...m, provenance: { claims: evt.claims, summary: evt.summary } } : m)) }));
        } else if (evt.type === "error") {
          patch((t) => ({ ...t, messages: t.messages.map((m) => (m.id === assistantId ? { ...m, content: m.content || `⚠️ ${evt.error}`, streaming: false } : m)) }));
          setBackendError(evt.error);
        }
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setBackendError(messageOf(e));
        patch((t) => ({ ...t, messages: t.messages.map((m) => (m.id === assistantId ? { ...m, content: m.content || `⚠️ ${messageOf(e)}` } : m)) }));
      }
    } finally {
      streamAbortRef.current = null;
      patch((t) => ({
        ...t,
        updatedAt: Date.now(),
        messages: t.messages.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)),
      }));
      setIsStreaming(false);
    }
  }, [activeThreadId]);

  const messages = activeThread?.messages ?? [];

  // Storage: real bytes from loaded documents (best-effort; per active workspace).
  const storageUsed = documents.reduce((s, d) => s + d.size, 0);

  return (
    <MindvaultContext.Provider
      value={{
        workspaces,
        activeWorkspace,
        setActiveWorkspace: handleSetActiveWorkspace,
        createWorkspace,
        deleteWorkspace,
        toggleWorkspaceStar,
        documents,
        uploads,
        enqueueFiles,
        deleteDocument,
        repairDocument,
        readAgain,
        refreshDocuments,
        refreshWorkspaces,
        moveDocument,
        moveDocuments,
        deleteDocuments,
        threads,
        workspaceThreads,
        activeThread,
        activeThreadId,
        setActiveThread,
        createThread,
        renameThread,
        deleteThread,
        toggleThreadStar,
        messages,
        sendMessage,
        regenerateLast,
        editMessage,
        clearChat,
        isStreaming,
        stopStreaming,
        storageUsed,
        backendError,
      }}
    >
      {children}
    </MindvaultContext.Provider>
  );
}

// ============================================================================
// Helpers
// ============================================================================

function toWorkspace(w: api.ApiWorkspace): Workspace {
  return { id: w.id, name: w.name, emoji: w.emoji, starred: w.starred, myRole: w.myRole };
}

function toThread(t: api.ApiThread): Thread {
  return {
    id: t.id,
    title: t.title,
    workspaceId: t.workspaceId,
    messages: [],
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    starred: t.starred,
  };
}

function toChatMessage(m: api.ApiMessage): ChatMessage {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    sources: m.sources?.map((s) => ({ id: s.id, name: s.name, kind: s.kind, references: s.references, readInFull: s.readInFull, used: s.used, chunks: s.chunks })),
    provenance: m.provenance,
    createdAt: m.createdAt,
  };
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const isInProgress = (status: string) =>
  ["queued", "transcribing", "vectorizing", "processing"].includes((status || "").toLowerCase());

// Poll a document's status until it reaches a terminal state. A large file can take many
// minutes (the embedding provider's per-minute limit is waited out), so keep checking for
// hours, but less often after the first two minutes.
async function pollUntilDone(
  documentId: string,
  onStatus: (status: string) => void,
): Promise<void> {
  const startedAt = Date.now();
  const maxMs = 3 * 60 * 60 * 1000;
  // A freshly-created document can return 404 from the status endpoint for a
  // little while (it's committed, but a fresh read connection races with the
  // background ingest task's writes). That's "not visible yet", NOT a failure —
  // keep waiting, within reason: a document deleted mid-upload stays 404 forever.
  let networkErrors = 0;
  let notFound = 0;
  const maxNetworkErrors = 6;
  const maxNotFound = 60;

  while (Date.now() - startedAt < maxMs) {
    try {
      const s = await api.getDocumentStatus(documentId);
      networkErrors = 0;
      if ("notFound" in s) {
        notFound += 1;
        if (notFound >= maxNotFound) return;
      } else {
        notFound = 0;
        onStatus(s.status);
        if (s.status === "ready" || s.status === "error") return;
      }
    } catch {
      networkErrors += 1;
      if (networkErrors >= maxNetworkErrors) {
        onStatus("error");
        return;
      }
    }
    const intervalMs = Date.now() - startedAt < 120_000 ? 800 : 4000;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}
