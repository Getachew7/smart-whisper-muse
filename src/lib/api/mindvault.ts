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
import { reached, setPing, unreachable, UNREACHABLE } from "@/lib/connection";
import type { FileKind } from "@/context/MindvaultContext";

// Render a FastAPI error `detail` (a string, or a 422 array of {loc, msg}) as a
// readable single line — never String(obj) -> "[object Object]".
function formatErrorDetail(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((e) => {
        const loc = Array.isArray((e as { loc?: unknown[] })?.loc)
          ? (e as { loc: unknown[] }).loc.filter((part) => part !== "body").join(".")
          : "";
        const msg = (e as { msg?: string })?.msg ?? "invalid";
        return `${loc || "request body"}: ${msg}`;
      })
      .join("; ");
  }
  try {
    return JSON.stringify(detail);
  } catch {
    return String(detail);
  }
}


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
  starred: boolean;
  my_role: MemberRole;
}

interface WireThread {
  id: string;
  workspace_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
  starred: boolean;
}

interface WireMessage {
  id: number;
  thread_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  sources: WireSource[] | null;
  provenance?: { claims: ProvenanceClaim[]; summary: ProvenanceSummary } | null;
  created_at: string;
}

interface WireSource {
  filename: string;
  document_id: string;
  references?: number;
  read_in_full?: boolean;
  used?: boolean;
  chunks?: { text: string; score?: number | null; chunk_index?: number | null }[];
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
  folder?: string | null;
  problem?: string | null;
  has_original?: boolean;
  duplicate_of?: string | null;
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
  starred: boolean;
  /** What you may do here. An owner may also manage it. */
  myRole: MemberRole;
}

export interface ApiThread {
  id: string;
  workspaceId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  starred: boolean;
}

export interface ApiSource {
  id: string;   // document_id
  name: string; // filename
  kind: FileKind;
  references?: number;
  readInFull?: boolean;
  /** Does it support the answer? false: it was only searched. Missing: can't be told. */
  used?: boolean;
  chunks?: { text: string; score?: number | null; chunkIndex?: number | null }[];
}

export interface ApiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: ApiSource[];
  provenance?: { claims: ProvenanceClaim[]; summary: ProvenanceSummary };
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
  folder: string | null;
  /** Why it could not be read, or that its text was lost. */
  problem: string | null;
  /** MindVault keeps the file itself, so it can read it again. */
  hasOriginal: boolean;
  duplicateOf?: string | null;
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
  starred: w.starred,
  myRole: w.my_role,
});

const mapThread = (t: WireThread): ApiThread => ({
  id: t.id,
  workspaceId: t.workspace_id,
  title: t.title,
  createdAt: ms(t.created_at),
  updatedAt: ms(t.updated_at),
  messageCount: t.message_count,
  starred: t.starred,
});

const kindFromFilename = (name: string): FileKind => {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["mp3", "wav", "m4a"].includes(ext)) return "audio";
  if (["mp4", "mov", "mkv", "avi"].includes(ext)) return "video";
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "image";
  if (ext === "pdf") return "pdf";
  return "text";
};

const mapSource = (s: WireSource): ApiSource => ({
  id: s.document_id,
  name: s.filename,
  kind: kindFromFilename(s.filename),
  references: s.references,
  readInFull: s.read_in_full,
  used: s.used,
  chunks: s.chunks?.map((c) => ({ text: c.text, score: c.score, chunkIndex: c.chunk_index })),
});

const mapMessage = (m: WireMessage): ApiMessage => ({
  id: String(m.id),
  role: m.role === "assistant" ? "assistant" : "user",
  content: m.content,
  sources: m.sources ? m.sources.map(mapSource) : undefined,
  provenance: m.provenance ?? undefined,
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
  folder: d.folder ?? null,
  problem: d.problem ?? null,
  hasOriginal: d.has_original ?? false,
  duplicateOf: d.duplicate_of ?? null,
});

// ---------------------------------------------------------------------------
// Low-level fetch helpers
// ---------------------------------------------------------------------------

export const SIGNED_OUT_EVENT = "mindvault:signed-out";

/** Use this for every request to the backend: it sends the sign-in cookie, and returns the
 *  app to the sign-in screen when the backend says the session is over. */
const isThere = () => fetch(`${API_URL}/api/health`, { credentials: "include" }).then(() => true, () => false);
setPing(isThere);

/** Ask the server whether it is there, and let the app know. */
export async function checkServer(): Promise<void> {
  if (await isThere()) reached();
  else unreachable();
}

export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { credentials: "include", ...init });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    // The browser says no more than "Failed to fetch", also when the server is there and this
    // one request broke. So ask it something simple.
    if (await isThere()) throw new Error("Something went wrong in MindVault. An admin can see it in Settings, under Recent problems.");
    unreachable();
    throw new Error(UNREACHABLE);
  }
  reached();
  if (res.status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  return res;
}

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(`${API_URL}${path}`, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = formatErrorDetail(body.detail);
    } catch {
      /* non-JSON error body */
    }
    throw new Error(detail);
  }
  // Some endpoints (DELETE) return a small JSON; all our endpoints return JSON.
  return res.json() as Promise<T>;
}

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------

export interface Account {
  id: string;
  email: string;
  name: string;
  role: "admin" | "member";
  /** Still has the one-time password from an admin; the backend refuses everything else. */
  must_change_password: boolean;
}

export const getMe = async (): Promise<{ user: Account | null; needsSetup: boolean }> => {
  const r = await http<{ user: Account | null; needs_setup: boolean }>("/api/auth/me");
  return { user: r.user, needsSetup: r.needs_setup };
};

const enter = async (path: string, body: object): Promise<Account> =>
  (await http<{ user: Account }>(path, { method: "POST", body: JSON.stringify(body) })).user;

export const signIn = (email: string, password: string) =>
  enter("/api/auth/login", { email, password });

export const createFirstAccount = (input: { name: string; email: string; password: string }) =>
  enter("/api/auth/setup", input);

export const changePassword = (current: string, next: string) =>
  enter("/api/auth/password", { current, new: next });

export const signOut = async (): Promise<void> => {
  await http("/api/auth/logout", { method: "POST" });
};

// ---------------------------------------------------------------------------
// People (admins), and who belongs to a workspace (its owners and admins)
// ---------------------------------------------------------------------------

export type MemberRole = "owner" | "member";

export interface Person extends Account {
  active: boolean;
  last_sign_in: string | null;
}

export interface WorkspaceMembers {
  members: { id: string; name: string; email: string; active: boolean; role: MemberRole }[];
  others: { id: string; name: string; email: string }[];
}

export interface WorkspaceOverview {
  id: string;
  name: string;
  document_count: number;
  members: { id: string; name: string; email: string; role: MemberRole }[];
}

export interface ActivityEntry {
  id: number;
  at: string;
  who: string;
  action: string;
  workspace: string;
  detail: string;
}

export const listPeople = () => http<Person[]>("/api/admin/people");

export const addPerson = (input: { name: string; email: string; role: Account["role"] }) =>
  http<{ person: Person; one_time_password: string }>("/api/admin/people", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const updatePerson = (id: string, patch: { role?: Account["role"]; active?: boolean }) =>
  http<Person>(`/api/admin/people/${id}`, { method: "PATCH", body: JSON.stringify(patch) });

export const resetPassword = async (id: string): Promise<string> =>
  (await http<{ one_time_password: string }>(`/api/admin/people/${id}/password`, { method: "POST" }))
    .one_time_password;

export const listAllWorkspaces = () => http<WorkspaceOverview[]>("/api/admin/workspaces");

export const listActivity = (before?: number) =>
  http<{ entries: ActivityEntry[]; more: boolean }>(
    `/api/admin/activity${before ? `?before=${before}` : ""}`,
  );

export const listMembers = (workspaceId: string) =>
  http<WorkspaceMembers>(`/api/workspaces/${workspaceId}/members`);

export const setMember = (workspaceId: string, userId: string, role: MemberRole) =>
  http<WorkspaceMembers>(`/api/workspaces/${workspaceId}/members/${userId}`, {
    method: "PUT",
    body: JSON.stringify({ role }),
  });

export const removeMember = (workspaceId: string, userId: string) =>
  http<WorkspaceMembers>(`/api/workspaces/${workspaceId}/members/${userId}`, { method: "DELETE" });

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

export const setWorkspaceStarred = async (id: string, starred: boolean): Promise<ApiWorkspace> =>
  mapWorkspace(
    await http<WireWorkspace>(`/api/workspaces/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ starred }),
    }),
  );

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

export const setThreadStarred = async (id: string, starred: boolean): Promise<ApiThread> =>
  mapThread(
    await http<WireThread>(`/api/threads/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ starred }),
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

export interface RetrievalStats {
  avgSources: number;
  avgChunks: number;
  fullReadAnswers: number;
  searchAnswers: number;
  sourcesHistogram: { "1": number; "2": number; "3": number; "4+": number };
}

export interface AnalyticsData {
  totalAnswers: number;
  groundedAnswers: number;
  unbackedAnswers: number;
  groundingRate: number; // 0..1
  documentCount: number;
  topCited: { documentId: string; filename: string; answers: number }[];
  neverCited: { documentId: string; filename: string }[];
  answersPerDay: { date: string; count: number }[];
  retrieval: RetrievalStats;
  /** What the check of each statement against the files found, over all answers. */
  statements: { supported: number; partial: number; notFound: number };
}

interface WireAnalytics {
  statements?: { supported: number; partial: number; not_found: number };
  total_answers: number;
  grounded_answers: number;
  unbacked_answers: number;
  grounding_rate: number;
  document_count: number;
  top_cited: { document_id: string; filename: string; answers: number }[];
  never_cited: { document_id: string; filename: string }[];
  answers_per_day: { date: string; count: number }[];
  retrieval?: {
    avg_sources: number;
    avg_chunks: number;
    full_read_answers: number;
    search_answers: number;
    sources_histogram: { "1": number; "2": number; "3": number; "4+": number };
  };
}

/** Workspace-wide trust + usage metrics (grounding, citations, coverage, trend). */
export const getAnalytics = async (workspaceId: string): Promise<AnalyticsData> => {
  const d = await http<WireAnalytics>(
    `/api/documents/analytics?workspace_id=${encodeURIComponent(workspaceId)}`,
  );
  return {
    totalAnswers: d.total_answers,
    groundedAnswers: d.grounded_answers,
    unbackedAnswers: d.unbacked_answers,
    groundingRate: d.grounding_rate,
    documentCount: d.document_count,
    topCited: d.top_cited.map((x) => ({ documentId: x.document_id, filename: x.filename, answers: x.answers })),
    neverCited: d.never_cited.map((x) => ({ documentId: x.document_id, filename: x.filename })),
    answersPerDay: d.answers_per_day.map((x) => ({ date: x.date, count: x.count })),
    statements: {
      supported: d.statements?.supported ?? 0,
      partial: d.statements?.partial ?? 0,
      notFound: d.statements?.not_found ?? 0,
    },
    retrieval: {
      avgSources: d.retrieval?.avg_sources ?? 0,
      avgChunks: d.retrieval?.avg_chunks ?? 0,
      fullReadAnswers: d.retrieval?.full_read_answers ?? 0,
      searchAnswers: d.retrieval?.search_answers ?? 0,
      sourcesHistogram: d.retrieval?.sources_histogram ?? { "1": 0, "2": 0, "3": 0, "4+": 0 },
    },
  };
};

// ---- The Ledger: aggregated decisions / action items / facts -------------
interface WireLedgerItem {
  text: string;
  date: string;
  source: { document_id: string; filename: string };
}
interface WireLedgerAction extends WireLedgerItem {
  key: string;
  done: boolean;
}
interface WireLedger {
  workspace_id: string;
  meetings: number;
  people: string[];
  decisions: WireLedgerItem[];
  actions: WireLedgerAction[];
  facts: WireLedgerItem[];
}

export interface LedgerItem {
  text: string;
  date: string;
  source: { documentId: string; filename: string };
}
export interface LedgerAction extends LedgerItem {
  key: string;
  done: boolean;
}
export interface LedgerData {
  meetings: number;
  people: string[];
  decisions: LedgerItem[];
  actions: LedgerAction[];
  facts: LedgerItem[];
}

const mapLedgerItem = (x: WireLedgerItem): LedgerItem => ({
  text: x.text,
  date: x.date,
  source: { documentId: x.source.document_id, filename: x.source.filename },
});

export const getLedger = async (workspaceId: string): Promise<LedgerData> => {
  const d = await http<WireLedger>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/ledger`,
  );
  return {
    meetings: d.meetings,
    people: d.people,
    decisions: d.decisions.map(mapLedgerItem),
    actions: d.actions.map((x) => ({ ...mapLedgerItem(x), key: x.key, done: x.done })),
    facts: d.facts.map(mapLedgerItem),
  };
};

export const setActionState = async (
  workspaceId: string,
  key: string,
  done: boolean,
): Promise<{ key: string; done: boolean }> =>
  http(`/api/workspaces/${encodeURIComponent(workspaceId)}/ledger/action`, {
    method: "POST",
    body: JSON.stringify({ key, done }),
  });

// ---- Timeline: chronological trace of a topic across meetings -------------
interface WireTimelineEntry {
  date: string;
  text: string;
  kind: string;
  source: { document_id: string; filename: string };
  score: number;
}
interface WireTimeline {
  workspace_id: string;
  query: string;
  entries: WireTimelineEntry[];
}

export interface TimelineEntry {
  date: string;
  text: string;
  kind: string; // "decision" | "fact" | "action"
  source: { documentId: string; filename: string };
  score: number;
}
export interface TimelineData {
  query: string;
  entries: TimelineEntry[];
}

export const getTimeline = async (workspaceId: string, q: string): Promise<TimelineData> => {
  const d = await http<WireTimeline>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/timeline?q=${encodeURIComponent(q)}`,
  );
  return {
    query: d.query,
    entries: d.entries.map((e) => ({
      date: e.date,
      text: e.text,
      kind: e.kind,
      source: { documentId: e.source.document_id, filename: e.source.filename },
      score: e.score,
    })),
  };
};

export const getDocumentStatus = async (
  documentId: string,
): Promise<{ id: string; status: string; chunkCount: number } | { notFound: true }> => {
  const res = await apiFetch(`${API_URL}/api/documents/${documentId}/status`);
  if (res.status === 404) return { notFound: true };
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const r = (await res.json()) as { id: string; status: string; chunk_count: number };
  return { id: r.id, status: r.status, chunkCount: r.chunk_count };
};

export const deleteDocument = async (id: string): Promise<void> => {
  await http(`/api/documents/${id}`, { method: "DELETE" });
};

// File a document into a folder (folder name) or unfile it (null). Folders are
// implicit — naming a new one here creates it; emptying the last doc removes it.
export const setDocumentFolder = async (
  id: string,
  folder: string | null,
): Promise<ApiDocument> =>
  mapDocument(
    await http<WireDocument>(`/api/documents/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ folder }),
    }),
  );

// Move many documents into a folder (or unfile them) in one atomic request.
export const moveDocuments = async (
  ids: string[],
  folder: string | null,
): Promise<{ moved: number; folder: string | null }> =>
  http<{ moved: number; folder: string | null }>(`/api/documents/batch/move`, {
    method: "POST",
    body: JSON.stringify({ ids, folder }),
  });

// Delete many documents (and their vector chunks) in one request.
export const deleteDocuments = async (
  ids: string[],
): Promise<{ deleted: number }> =>
  http<{ deleted: number }>(`/api/documents/batch/delete`, {
    method: "POST",
    body: JSON.stringify({ ids }),
  });

// Full text of a document, as ordered chunks, for the in-context reader.
export interface DocChunk {
  chunkIndex: number;
  text: string;
}
export interface DocText {
  documentId: string;
  filename: string;
  chunks: DocChunk[];
  /** For a recording: when each line of the transcript starts, as [seconds, its first letters]. */
  timings: [number, string][];
}
interface WireDocText {
  document_id: string;
  filename: string;
  chunks: { chunk_index: number; text: string }[];
  timings?: [number, string][];
}

// URL for a document's retained original file — inline for viewing, or with
// download=true as an attachment. 404s for documents ingested before retention.
export const rawDocumentUrl = (documentId: string, download = false): string =>
  `${API_URL}/api/documents/${encodeURIComponent(documentId)}/raw${download ? "?download=1" : ""}`;

export const getDocumentText = async (documentId: string): Promise<DocText> => {
  const d = await http<WireDocText>(`/api/documents/${encodeURIComponent(documentId)}/text`);
  return {
    documentId: d.document_id,
    filename: d.filename,
    chunks: (d.chunks ?? []).map((c) => ({ chunkIndex: c.chunk_index, text: c.text })),
    timings: d.timings ?? [],
  };
};

/** Upload a file to a workspace. Returns the (initially 'queued') document. */
export const uploadDocument = async (
  workspaceId: string,
  file: File,
): Promise<ApiDocument> => {
  const form = new FormData();
  form.append("file", file);
  form.append("workspace_id", workspaceId);
  return sendFile(`${API_URL}/api/upload`, form);
};

/** Read a document again, from the kept original or from `file`. Its id stays. */
export const repairDocument = async (documentId: string, file?: File): Promise<ApiDocument> => {
  const form = new FormData();
  if (file) form.append("file", file);
  form.append("again", "true");
  return sendFile(`${API_URL}/api/documents/${documentId}/repair`, form);
};

async function sendFile(url: string, form: FormData): Promise<ApiDocument> {
  const res = await apiFetch(url, { method: "POST", body: form });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = formatErrorDetail(body.detail);
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  return mapDocument(await res.json());
}

// ---------------------------------------------------------------------------
// Settings (live provider config)
// ---------------------------------------------------------------------------

export interface ApiSettings {
  llmProvider: string;
  cloudModel: string;
  localModel: string;
  cerebrasModel: string;
  cerebrasBaseUrl: string;
  hasCerebrasKey: boolean;
  cerebrasKeyHint: string;
  customModel: string;
  customBaseUrl: string;
  hasCustomKey: boolean;
  customKeyHint: string;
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
  readScansEnabled: boolean;
  backup: { enabled: boolean; time: string; keep: string; folder: string };
  hasDeepgramKey: boolean;
  deepgramKeyHint: string;
  ollamaBaseUrl: string;
  embeddingDim: number;
  cloudContextChars: number;
  cerebrasContextChars: number;
  customContextChars: number;
  localContextChars: number;
  hasGoogleKey: boolean;
  googleKeyHint: string;
}

interface WireSettings {
  llm_provider: string;
  cloud_model: string;
  local_model: string;
  cerebras_model: string;
  cerebras_base_url: string;
  has_cerebras_key: boolean;
  cerebras_key_hint: string;
  custom_model: string;
  custom_base_url: string;
  has_custom_key: boolean;
  custom_key_hint: string;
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
  read_scans_enabled?: boolean;
  backup_enabled: boolean;
  backup_time: string;
  backup_keep: number;
  backup_folder: string;
  has_deepgram_key: boolean;
  deepgram_key_hint: string;
  ollama_base_url: string;
  embedding_dim: number;
  cloud_context_chars: number;
  cerebras_context_chars: number;
  custom_context_chars: number;
  local_context_chars: number;
  has_google_key: boolean;
  google_key_hint: string;
}

const mapSettings = (s: WireSettings): ApiSettings => ({
  llmProvider: s.llm_provider,
  cloudModel: s.cloud_model,
  localModel: s.local_model,
  cerebrasModel: s.cerebras_model,
  cerebrasBaseUrl: s.cerebras_base_url,
  hasCerebrasKey: s.has_cerebras_key,
  cerebrasKeyHint: s.cerebras_key_hint,
  customModel: s.custom_model,
  customBaseUrl: s.custom_base_url,
  hasCustomKey: s.has_custom_key,
  customKeyHint: s.custom_key_hint,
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
  readScansEnabled: s.read_scans_enabled ?? true,
  backup: {
    enabled: s.backup_enabled,
    time: s.backup_time,
    keep: String(s.backup_keep),
    folder: s.backup_folder,
  },
  hasDeepgramKey: s.has_deepgram_key,
  deepgramKeyHint: s.deepgram_key_hint,
  ollamaBaseUrl: s.ollama_base_url,
  embeddingDim: s.embedding_dim,
  cloudContextChars: s.cloud_context_chars,
  cerebrasContextChars: s.cerebras_context_chars,
  customContextChars: s.custom_context_chars,
  localContextChars: s.local_context_chars,
  hasGoogleKey: s.has_google_key,
  googleKeyHint: s.google_key_hint,
});

export interface SettingsPatch {
  llm_provider?: string;
  cloud_model?: string;
  local_model?: string;
  cerebras_model?: string;
  cerebras_base_url?: string;
  cerebras_api_key?: string; // omit to leave unchanged
  custom_model?: string;
  custom_base_url?: string;
  custom_api_key?: string; // omit to leave unchanged
  embedding_provider?: string;
  cloud_embedding_model?: string;
  embedding_model?: string;
  transcription_provider?: string;
  groq_transcription_model?: string;
  groq_api_key?: string;
  deepgram_transcription_model?: string;
  deepgram_diarize?: boolean;
  ingest_summary_enabled?: boolean;
  read_scans_enabled?: boolean;
  backup_enabled?: boolean;
  backup_time?: string;
  backup_keep?: number;
  backup_folder?: string;
  deepgram_api_key?: string;
  cloud_transcription_model?: string;
  ollama_base_url?: string;
  embedding_dim?: number;
  cloud_context_chars?: number;
  cerebras_context_chars?: number;
  custom_context_chars?: number;
  local_context_chars?: number;
  google_api_key?: string; // omit to leave unchanged
}

export const getSettings = async (): Promise<ApiSettings> =>
  mapSettings(await http<WireSettings>("/api/settings"));

export interface ModelInfo {
  provider: string;
  model: string;
  /** Outside services that get questions, document text or recordings. Empty = none. */
  sendsTo: string[];
}

export const getModelInfo = async (): Promise<ModelInfo> => {
  const r = await http<{ provider_name: string; model: string; sends_to: string[] }>("/api/health");
  return { provider: r.provider_name, model: r.model, sendsTo: r.sends_to };
};

/** Human-readable label for the active LLM provider (for the header status). */
export function llmLabel(s: ApiSettings): { provider: string; detail: string; model: string; isLocal: boolean } {
  const p = (s.llmProvider || "").toUpperCase();
  if (p === "CEREBRAS") {
    const model = s.cerebrasModel;
    return { isLocal: false, provider: "Cerebras", detail: model || "cerebras", model: model || "cerebras model" };
  }
  if (p === "CUSTOM") {
    const host = (s.customBaseUrl || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    return { isLocal: false, provider: "Custom", detail: host || "custom endpoint", model: s.customModel || "custom model" };
  }
  const isLocal = p === "LOCAL";
  const model = isLocal ? s.localModel : s.cloudModel;
  return {
    isLocal,
    provider: isLocal ? "Ollama" : "Google",
    detail: isLocal ? (s.ollamaBaseUrl || "").replace(/^https?:\/\//, "") || "local" : model || "cloud",
    model: model || (isLocal ? "local model" : "cloud model"),
  };
}

export const updateSettings = async (patch: SettingsPatch): Promise<ApiSettings> =>
  mapSettings(
    await http<WireSettings>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(patch),
    }),
  );

export interface BackupStatus {
  running: boolean;
  error: string;
  note: string;
  folder: string;
  count: number;
  last: string | null;
  last_size: number;
  next: string | null;
}

export const getBackupStatus = (): Promise<BackupStatus> => http<BackupStatus>("/api/settings/backup");

/** Starts a backup; follow it with getBackupStatus. */
export const backUpNow = (): Promise<BackupStatus> => http<BackupStatus>("/api/settings/backup", { method: "POST" });

export interface Problem {
  /** When it last happened. */
  at: string;
  first: string;
  count: number;
  area: string;
  message: string;
  detail: string;
}

export interface ProblemLog {
  entries: Problem[];
  more: boolean;
  days: number;
  /** Up to when this admin has seen the list, and how many problems came after that. */
  seen: string;
  new: number;
}

/** What went wrong lately, newest first. For admins. Holds no questions, answers or document text. */
export const getProblems = () => http<ProblemLog>("/api/admin/problems");

/** `at` is the time of the newest problem on the screen. */
export const markProblemsSeen = (at: string) =>
  http<{ seen: string }>("/api/admin/problems/seen", { method: "POST", body: JSON.stringify({ at }) });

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

export interface ProvenanceClaim {
  claim: string;
  source: string;       // supporting document filename ("" if none)
  source_id?: string;   // supporting document id (for opening in the reader)
  excerpt: string;      // the supporting clause within that document
  confidence: number;   // 0..1
  grounded: boolean;    // false => flagged as unsupported
  // Absent on answers saved before the stricter check existed.
  status?: "supported" | "partial" | "not_found";
  excerpts?: string[];  // the quoted lines (excerpt is the first of them)
  missing?: string[];   // details or wording the quoted lines don't contain
  reason?: "" | "opposite" | "paraphrase" | "subject" | "source" | "combined";
}

export interface ProvenanceSummary {
  claims: number;
  grounded: number;
  flagged: number;
  all_grounded: boolean;
  supported?: number;
  partial?: number;
  not_found?: number;
}

export type ChatEvent =
  | { type: "sources"; sources: ApiSource[] }
  | { type: "delta"; phase: "thinking" | "answer"; text: string }
  | { type: "tool_call"; tool: string; args: Record<string, unknown> }
  | { type: "tool_result"; tool: string; result: string }
  | { type: "synthesis_step"; stage: string }
  | { type: "provenance"; claims: ProvenanceClaim[]; summary: ProvenanceSummary }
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
  originalRef?: string;
}

export async function extractInline(file: File): Promise<InlineAttachment> {
  const form = new FormData();
  form.append("file", file);
  const res = await apiFetch(`${API_URL}/api/chat/extract-inline`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = formatErrorDetail(body.detail);
    } catch { /* ignore */ }
    throw new Error(detail);
  }
  const d = await res.json();
  return { filename: d.filename, text: d.text, fullText: d.full_text, truncated: d.truncated, kind: d.kind, originalRef: d.original_ref };
}

/** Persist an already-extracted attachment to the workspace (no re-extraction). */
export async function saveDocumentFromText(
  workspaceId: string, filename: string, text: string, kind: string, originalRef?: string,
): Promise<{ id: string; status: string }> {
  const form = new FormData();
  form.append("workspace_id", workspaceId);
  form.append("filename", filename);
  form.append("text", text);
  form.append("kind", kind);
  if (originalRef) form.append("original_ref", originalRef);
  const res = await apiFetch(`${API_URL}/api/documents/from-text`, { method: "POST", body: form });
  if (!res.ok) throw new Error(`Save failed: ${res.status}`);
  return res.json();
}

export async function* streamChat(
  threadId: string,
  message: string,
  opts?: { topK?: number; signal?: AbortSignal; agentic?: boolean; deepSynthesis?: boolean; inlineAttachments?: InlineAttachment[] },
): AsyncGenerator<ChatEvent> {
  const res = await apiFetch(`${API_URL}/api/chat`, {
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
      if (body?.detail) detail = formatErrorDetail(body.detail);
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
          | { type: "provenance"; claims: ProvenanceClaim[]; summary: ProvenanceSummary }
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
