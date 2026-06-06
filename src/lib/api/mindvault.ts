/**
 * MindVault API client — the single place the frontend talks to the backend.
 *
 * Everything here returns data already mapped into the frontend's own types
 * (Workspace, Thread, Document, ChatMessage shapes from MindvaultContext), so
 * the rest of the app never sees backend field names like `size_bytes` or
 * `filename`. If the backend contract changes, this file is the only thing
 * that changes.
 */

import { API_URL } from "@/lib/config";
import type { FileKind } from "@/context/MindvaultContext";

// ---------------------------------------------------------------------------
// Backend wire types (snake_case, as FastAPI returns them)
// ---------------------------------------------------------------------------

interface WireWorkspace {
  id: string;
  name: string;
  emoji: string;
  system_prompt: string | null;
  chat_mode: string;
  created_at: string;
  updated_at: string;
  thread_count: number;
  document_count: number;
}

interface WireThread {
  id: string;
  workspace_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

interface WireMessage {
  id: number;
  thread_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  sources: WireSource[] | null;
  created_at: string;
}

interface WireSource {
  filename: string;
  document_id: string;
}

interface WireDocument {
  id: string;
  workspace_id: string;
  filename: string;
  kind: string;
  category: string | null;
  summary: string | null;
  size_bytes: number;
  status: string;
  chunk_count: number;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Frontend-facing shapes returned by this client
// ---------------------------------------------------------------------------

export interface ApiWorkspace {
  id: string;
  name: string;
  emoji: string;
  systemPrompt: string | null;
  chatMode: string;
  threadCount: number;
  documentCount: number;
}

export interface ApiThread {
  id: string;
  workspaceId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

export interface ApiSource {
  id: string;   // document_id
  name: string; // filename
  kind: FileKind;
}

export interface ApiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: ApiSource[];
  createdAt: number;
}

export interface ApiDocument {
  id: string;
  workspaceId: string;
  name: string;
  kind: FileKind;
  category: string;
  summary: string;
  size: number;
  status: string;
  chunkCount: number;
  addedAt: number;
}

// ---------------------------------------------------------------------------
// Mapping helpers (wire -> frontend)
// ---------------------------------------------------------------------------

const ms = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Date.now() : t;
};

const asKind = (k: string): FileKind =>
  k === "pdf" || k === "audio" || k === "video" ? k : "text";

const mapWorkspace = (w: WireWorkspace): ApiWorkspace => ({
  id: w.id,
  name: w.name,
  emoji: w.emoji,
  systemPrompt: w.system_prompt,
  chatMode: w.chat_mode,
  threadCount: w.thread_count,
  documentCount: w.document_count,
});

const mapThread = (t: WireThread): ApiThread => ({
  id: t.id,
  workspaceId: t.workspace_id,
  title: t.title,
  createdAt: ms(t.created_at),
  updatedAt: ms(t.updated_at),
  messageCount: t.message_count,
});

const mapSource = (s: WireSource): ApiSource => ({
  id: s.document_id,
  name: s.filename,
  kind: "text", // backend source refs don't carry kind; default is fine for the chip
});

const mapMessage = (m: WireMessage): ApiMessage => ({
  id: String(m.id),
  role: m.role === "assistant" ? "assistant" : "user",
  content: m.content,
  sources: m.sources ? m.sources.map(mapSource) : undefined,
  createdAt: ms(m.created_at),
});

const mapDocument = (d: WireDocument): ApiDocument => ({
  id: d.id,
  workspaceId: d.workspace_id,
  name: d.filename,
  kind: asKind(d.kind),
  category: d.category ?? "General",
  summary: d.summary ?? "",
  size: d.size_bytes,
  status: d.status,
  chunkCount: d.chunk_count,
  addedAt: ms(d.created_at),
});

// ---------------------------------------------------------------------------
// Low-level fetch helper
// ---------------------------------------------------------------------------

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* non-JSON error body */
    }
    throw new Error(detail);
  }
  // Some endpoints (DELETE) return a small JSON; all our endpoints return JSON.
  return res.json() as Promise<T>;
}

// ---------------------------------------------------------------------------
// Workspaces
// ---------------------------------------------------------------------------

export const listWorkspaces = async (): Promise<ApiWorkspace[]> =>
  (await http<WireWorkspace[]>("/api/workspaces")).map(mapWorkspace);

export const createWorkspace = async (input: {
  name: string;
  emoji?: string;
  system_prompt?: string | null;
  chat_mode?: "chat" | "query";
}): Promise<ApiWorkspace> =>
  mapWorkspace(
    await http<WireWorkspace>("/api/workspaces", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  );

export const deleteWorkspace = async (id: string): Promise<void> => {
  await http(`/api/workspaces/${id}`, { method: "DELETE" });
};

// ---------------------------------------------------------------------------
// Threads
// ---------------------------------------------------------------------------

export const listThreads = async (workspaceId: string): Promise<ApiThread[]> =>
  (await http<WireThread[]>(`/api/threads?workspace_id=${encodeURIComponent(workspaceId)}`)).map(
    mapThread,
  );

export const createThread = async (
  workspaceId: string,
  title?: string,
): Promise<ApiThread> =>
  mapThread(
    await http<WireThread>("/api/threads", {
      method: "POST",
      body: JSON.stringify({ workspace_id: workspaceId, title }),
    }),
  );

export const renameThread = async (id: string, title: string): Promise<ApiThread> =>
  mapThread(
    await http<WireThread>(`/api/threads/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),
  );

export const deleteThread = async (id: string): Promise<void> => {
  await http(`/api/threads/${id}`, { method: "DELETE" });
};

export const listMessages = async (threadId: string): Promise<ApiMessage[]> =>
  (await http<WireMessage[]>(`/api/threads/${threadId}/messages`)).map(mapMessage);

/** Delete the message at `index` (0-based) and everything after it in the thread. */
export const truncateThreadFrom = async (threadId: string, index: number): Promise<void> => {
  await http(`/api/threads/${threadId}/messages/from/index:${index}`, { method: "DELETE" });
};

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export const listDocuments = async (workspaceId: string): Promise<ApiDocument[]> =>
  (await http<WireDocument[]>(`/api/documents?workspace_id=${encodeURIComponent(workspaceId)}`)).map(
    mapDocument,
  );

export const getDocumentStatus = async (
  documentId: string,
): Promise<{ id: string; status: string; chunkCount: number } | { notFound: true }> => {
  const res = await fetch(`${API_URL}/api/documents/${documentId}/status`);
  if (res.status === 404) return { notFound: true };
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const r = (await res.json()) as { id: string; status: string; chunk_count: number };
  return { id: r.id, status: r.status, chunkCount: r.chunk_count };
};

export const deleteDocument = async (id: string): Promise<void> => {
  await http(`/api/documents/${id}`, { method: "DELETE" });
};

/** Upload a file to a workspace. Returns the (initially 'queued') document. */
export const uploadDocument = async (
  workspaceId: string,
  file: File,
): Promise<ApiDocument> => {
  const form = new FormData();
  form.append("file", file);
  form.append("workspace_id", workspaceId);
  const res = await fetch(`${API_URL}/api/upload`, { method: "POST", body: form });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  return mapDocument(await res.json());
};

// ---------------------------------------------------------------------------
// Settings (live provider config)
// ---------------------------------------------------------------------------

export interface ApiSettings {
  llmProvider: string;
  cloudModel: string;
  localModel: string;
  embeddingProvider: string;
  cloudEmbeddingModel: string;
  embeddingModel: string;
  transcriptionProvider: string;
  cloudTranscriptionModel: string;
  groqTranscriptionModel: string;
  hasGroqKey: boolean;
  groqKeyHint: string;
  deepgramTranscriptionModel: string;
  deepgramDiarize: boolean;
  ingestSummaryEnabled: boolean;
  hasDeepgramKey: boolean;
  deepgramKeyHint: string;
  ollamaBaseUrl: string;
  embeddingDim: number;
  hasGoogleKey: boolean;
  googleKeyHint: string;
}

interface WireSettings {
  llm_provider: string;
  cloud_model: string;
  local_model: string;
  embedding_provider: string;
  cloud_embedding_model: string;
  embedding_model: string;
  transcription_provider: string;
  cloud_transcription_model: string;
  groq_transcription_model: string;
  has_groq_key: boolean;
  groq_key_hint: string;
  deepgram_transcription_model: string;
  deepgram_diarize: boolean;
  ingest_summary_enabled: boolean;
  has_deepgram_key: boolean;
  deepgram_key_hint: string;
  ollama_base_url: string;
  embedding_dim: number;
  has_google_key: boolean;
  google_key_hint: string;
}

const mapSettings = (s: WireSettings): ApiSettings => ({
  llmProvider: s.llm_provider,
  cloudModel: s.cloud_model,
  localModel: s.local_model,
  embeddingProvider: s.embedding_provider,
  cloudEmbeddingModel: s.cloud_embedding_model,
  embeddingModel: s.embedding_model,
  transcriptionProvider: s.transcription_provider,
  cloudTranscriptionModel: s.cloud_transcription_model,
  groqTranscriptionModel: s.groq_transcription_model,
  hasGroqKey: s.has_groq_key,
  groqKeyHint: s.groq_key_hint,
  deepgramTranscriptionModel: s.deepgram_transcription_model,
  deepgramDiarize: s.deepgram_diarize,
  ingestSummaryEnabled: s.ingest_summary_enabled,
  hasDeepgramKey: s.has_deepgram_key,
  deepgramKeyHint: s.deepgram_key_hint,
  ollamaBaseUrl: s.ollama_base_url,
  embeddingDim: s.embedding_dim,
  hasGoogleKey: s.has_google_key,
  googleKeyHint: s.google_key_hint,
});

export interface SettingsPatch {
  llm_provider?: string;
  cloud_model?: string;
  local_model?: string;
  embedding_provider?: string;
  cloud_embedding_model?: string;
  embedding_model?: string;
  transcription_provider?: string;
  groq_transcription_model?: string;
  groq_api_key?: string;
  deepgram_transcription_model?: string;
  deepgram_diarize?: boolean;
  ingest_summary_enabled?: boolean;
  deepgram_api_key?: string;
  cloud_transcription_model?: string;
  ollama_base_url?: string;
  embedding_dim?: number;
  google_api_key?: string; // omit to leave unchanged
}

export const getSettings = async (): Promise<ApiSettings> =>
  mapSettings(await http<WireSettings>("/api/settings"));

export const updateSettings = async (patch: SettingsPatch): Promise<ApiSettings> =>
  mapSettings(
    await http<WireSettings>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(patch),
    }),
  );

export const reembedWorkspace = async (
  workspaceId: string,
): Promise<{ reembedded: number; failed: number; errors: string[] }> => {
  const r = await http<{ workspace_id: string; reembedded: number; failed: number; errors?: string[] }>(
    `/api/settings/reembed/${workspaceId}`,
    { method: "POST" },
  );
  return { reembedded: r.reembedded, failed: r.failed, errors: r.errors ?? [] };
};

// ---------------------------------------------------------------------------
// Chat (SSE streaming)
// ---------------------------------------------------------------------------

export type ChatEvent =
  | { type: "sources"; sources: ApiSource[] }
  | { type: "delta"; phase: "thinking" | "answer"; text: string }
  | { type: "tool_call"; tool: string; args: Record<string, unknown> }
  | { type: "tool_result"; tool: string; result: string }
  | { type: "synthesis_step"; stage: string }
  | { type: "done" }
  | { type: "error"; error: string };

/**
 * Stream a chat reply as an async generator of typed events. The backend sends
 * Server-Sent Events; we parse them off the fetch body reader (EventSource
 * can't POST, so we read the stream manually).
 *
 *   for await (const evt of streamChat(threadId, message)) { ... }
 */
export interface InlineAttachment {
  filename: string;
  text: string;
  fullText?: string;
  truncated?: boolean;
  kind?: string;
}

export async function extractInline(file: File): Promise<InlineAttachment> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_URL}/api/chat/extract-inline`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
    } catch { /* ignore */ }
    throw new Error(detail);
  }
  const d = await res.json();
  return { filename: d.filename, text: d.text, fullText: d.full_text, truncated: d.truncated, kind: d.kind };
}

/** Persist an already-extracted attachment to the workspace (no re-extraction). */
export async function saveDocumentFromText(
  workspaceId: string, filename: string, text: string, kind: string,
): Promise<{ id: string; status: string }> {
  const form = new FormData();
  form.append("workspace_id", workspaceId);
  form.append("filename", filename);
  form.append("text", text);
  form.append("kind", kind);
  const res = await fetch(`${API_URL}/api/documents/from-text`, { method: "POST", body: form });
  if (!res.ok) throw new Error(`Save failed: ${res.status}`);
  return res.json();
}

export async function* streamChat(
  threadId: string,
  message: string,
  opts?: { topK?: number; signal?: AbortSignal; agentic?: boolean; deepSynthesis?: boolean; inlineAttachments?: InlineAttachment[] },
): AsyncGenerator<ChatEvent> {
  const res = await fetch(`${API_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      thread_id: threadId,
      message,
      top_k: opts?.topK ?? 4,
      agentic: opts?.agentic ?? false,
      deep_synthesis: opts?.deepSynthesis ?? false,
      inline_attachments: opts?.inlineAttachments ?? [],
    }),
    signal: opts?.signal,
  });

  if (!res.ok || !res.body) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
    } catch {
      /* ignore */
    }
    yield { type: "error", error: detail };
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // SSE frames are separated by a blank line. Each frame has `data: <json>`.
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const line = frame.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      const json = line.slice("data: ".length);
      try {
        const raw = JSON.parse(json) as
          | { type: "sources"; sources: WireSource[] }
          | { type: "delta"; phase: "thinking" | "answer"; text: string }
          | { type: "tool_call"; tool: string; args: Record<string, unknown> }
          | { type: "tool_result"; tool: string; result: string }
          | { type: "synthesis_step"; stage: string }
          | { type: "done" }
          | { type: "error"; error: string };
        if (raw.type === "sources") {
          yield { type: "sources", sources: raw.sources.map(mapSource) };
        } else {
          yield raw;
        }
      } catch {
        /* skip malformed frame */
      }
    }
  }
}
