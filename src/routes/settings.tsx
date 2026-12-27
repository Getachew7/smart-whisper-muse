import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AlertTriangle, Check, Loader2, RefreshCw, Save } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import * as api from "@/lib/api/mindvault";
import type { ApiSettings, SettingsPatch } from "@/lib/api/mindvault";
import { AdminOnly } from "@/components/AccountGate";
import { BackupSettings, type BackupValues } from "@/components/BackupSettings";
import { ProblemsNotice, RecentProblems, useProblemLog } from "@/components/RecentProblems";
import { useMindvault } from "@/context/MindvaultContext";
import { useBackAgain } from "@/lib/connection";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — MINDVAULT" },
      { name: "description", content: "Configure your LLM and embedding providers — local or cloud." },
      { property: "og:title", content: "Settings — MINDVAULT" },
      { property: "og:description", content: "Tune your private knowledge OS." },
    ],
  }),
  component: () => (
    <AdminOnly>
      <SettingsPage />
    </AdminOnly>
  ),
});

type Provider = "CLOUD" | "LOCAL";
type LlmProvider = "CLOUD" | "CEREBRAS" | "CUSTOM" | "LOCAL";
type TProvider = "LOCAL" | "GEMINI" | "GROQ" | "DEEPGRAM";

function Segmented<T extends string>({
  value,
  onChange,
  options,
  labels,
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly T[];
  labels: Record<T, string>;
}) {
  return (
    <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
      {options.map((opt) => (
        <button
          key={opt}
          type="button"
          onClick={() => onChange(opt)}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition ${
            value === opt
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {labels[opt]}
        </button>
      ))}
    </div>
  );
}

function Row({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-4 border-b border-border last:border-0 gap-6">
      <div className="min-w-0">
        <div className="text-sm font-medium">{title}</div>
        <div className="text-xs text-muted-foreground mt-0.5">{desc}</div>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

// Per-provider "reading window": how much text the active model reads in one
// pass, in characters. Shows a live ~token estimate so a value can be sanity-
// checked against the model's documented window without anyone memorizing the
// ~4-chars-per-token rule. Stored/sent as characters.
function ContextRow({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const n = parseInt(value, 10);
  const tokens = Number.isFinite(n) && n > 0 ? `≈ ${Math.round(n / 4 / 1000)}k tokens` : "";
  return (
    <Row
      title="Reading window"
      desc="How much text the model can read at once (characters). Larger reads more per pass; bigger than the model's real window will overflow."
    >
      <div className="flex flex-col items-end gap-1">
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          inputMode="numeric"
          className="w-64 bg-surface border-border font-mono text-sm"
        />
        {tokens && <span className="text-[11px] text-muted-foreground">{tokens}</span>}
      </div>
    </Row>
  );
}

// Parse a reading-window field to a positive int, or undefined to leave it
// unchanged (blank/garbage shouldn't clobber a saved value).
const ctxNum = (v: string): number | undefined => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

function SettingsPage() {
  const { activeWorkspace } = useMindvault();
  const problems = useProblemLog();
  const [settings, setSettings] = useState<ApiSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // editable fields
  const [llmProvider, setLlmProvider] = useState<LlmProvider>("CLOUD");
  const [cloudModel, setCloudModel] = useState("");
  const [localModel, setLocalModel] = useState("");
  const [cerebrasModel, setCerebrasModel] = useState("");
  const [cerebrasKey, setCerebrasKey] = useState("");
  const [hasCerebrasKey, setHasCerebrasKey] = useState(false);
  const [cerebrasHint, setCerebrasHint] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const [customKey, setCustomKey] = useState("");
  const [hasCustomKey, setHasCustomKey] = useState(false);
  const [customHint, setCustomHint] = useState("");
  const [cloudCtx, setCloudCtx] = useState("");
  const [cerebrasCtx, setCerebrasCtx] = useState("");
  const [customCtx, setCustomCtx] = useState("");
  const [localCtx, setLocalCtx] = useState("");
  const [embProvider, setEmbProvider] = useState<Provider>("LOCAL");
  const [cloudEmbModel, setCloudEmbModel] = useState("");
  const [embModel, setEmbModel] = useState("");
  const [transcriptionProvider, setTranscriptionProvider] = useState<TProvider>("LOCAL");
  const [cloudTranscriptionModel, setCloudTranscriptionModel] = useState("");
  const [groqModel, setGroqModel] = useState("");
  const [groqKey, setGroqKey] = useState("");
  const [hasGroqKey, setHasGroqKey] = useState(false);
  const [groqHint, setGroqHint] = useState("");
  const [deepgramModel, setDeepgramModel] = useState("");
  const [deepgramKey, setDeepgramKey] = useState("");
  const [hasDeepgramKey, setHasDeepgramKey] = useState(false);
  const [deepgramHint, setDeepgramHint] = useState("");
  const [deepgramDiarize, setDeepgramDiarize] = useState(true);
  const [ingestSummary, setIngestSummary] = useState(false);
  const [readScans, setReadScans] = useState(true);
  const [backup, setBackup] = useState<BackupValues>({ enabled: true, time: "13:00", keep: "14", folder: "" });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [ollamaUrl, setOllamaUrl] = useState("");
  const [apiKey, setApiKey] = useState(""); // blank = leave unchanged

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reembedding, setReembedding] = useState(false);
  const [reembedMsg, setReembedMsg] = useState<string | null>(null);

  // initial embedding provider, to detect a change on save
  const [initialEmbProvider, setInitialEmbProvider] = useState<Provider>("LOCAL");

  const back = useBackAgain();
  const loaded = settings !== null;
  useEffect(() => {
    if (loaded) return;                       // never over what somebody is typing
    (async () => {
      try {
        const s = await api.getSettings();
        setLoadError(null);
        setSettings(s);
        setLlmProvider((s.llmProvider as LlmProvider) ?? "CLOUD");
        setCloudModel(s.cloudModel);
        setLocalModel(s.localModel);
        setCerebrasModel(s.cerebrasModel);
        setHasCerebrasKey(s.hasCerebrasKey);
        setCerebrasHint(s.cerebrasKeyHint);
        setCustomModel(s.customModel);
        setCustomBaseUrl(s.customBaseUrl);
        setHasCustomKey(s.hasCustomKey);
        setCustomHint(s.customKeyHint);
        setCloudCtx(String(s.cloudContextChars));
        setCerebrasCtx(String(s.cerebrasContextChars));
        setCustomCtx(String(s.customContextChars));
        setLocalCtx(String(s.localContextChars));
        setEmbProvider((s.embeddingProvider as Provider) ?? "LOCAL");
        setInitialEmbProvider((s.embeddingProvider as Provider) ?? "LOCAL");
        setCloudEmbModel(s.cloudEmbeddingModel);
        setEmbModel(s.embeddingModel);
        setTranscriptionProvider((s.transcriptionProvider as TProvider) ?? "LOCAL");
        setCloudTranscriptionModel(s.cloudTranscriptionModel);
        setGroqModel(s.groqTranscriptionModel);
        setHasGroqKey(s.hasGroqKey);
        setGroqHint(s.groqKeyHint);
        setDeepgramModel(s.deepgramTranscriptionModel);
        setHasDeepgramKey(s.hasDeepgramKey);
        setDeepgramHint(s.deepgramKeyHint);
        setDeepgramDiarize(s.deepgramDiarize);
        setIngestSummary(s.ingestSummaryEnabled);
        setReadScans(s.readScansEnabled);
        setBackup(s.backup);
        setOllamaUrl(s.ollamaBaseUrl);
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, [loaded, back]);

  const embProviderChanged = embProvider !== initialEmbProvider;

  const onSave = async () => {
    setSaving(true);
    setSaved(false);
    setSaveError(null);
    try {
      const patch: SettingsPatch = {
        llm_provider: llmProvider,
        cloud_model: cloudModel,
        local_model: localModel,
        cerebras_model: cerebrasModel,
        custom_model: customModel,
        custom_base_url: customBaseUrl,
        embedding_provider: embProvider,
        cloud_embedding_model: cloudEmbModel,
        embedding_model: embModel,
        transcription_provider: transcriptionProvider,
        cloud_transcription_model: cloudTranscriptionModel,
        groq_transcription_model: groqModel,
        deepgram_transcription_model: deepgramModel,
        deepgram_diarize: deepgramDiarize,
        ingest_summary_enabled: ingestSummary,
        read_scans_enabled: readScans,
        backup_enabled: backup.enabled,
        backup_time: backup.time,
        backup_keep: Number(backup.keep) || 0,
        backup_folder: backup.folder,
        ...(groqKey.trim() ? { groq_api_key: groqKey.trim() } : {}),
        ...(deepgramKey.trim() ? { deepgram_api_key: deepgramKey.trim() } : {}),
        ...(ctxNum(cloudCtx) ? { cloud_context_chars: ctxNum(cloudCtx) } : {}),
        ...(ctxNum(cerebrasCtx) ? { cerebras_context_chars: ctxNum(cerebrasCtx) } : {}),
        ...(ctxNum(customCtx) ? { custom_context_chars: ctxNum(customCtx) } : {}),
        ...(ctxNum(localCtx) ? { local_context_chars: ctxNum(localCtx) } : {}),
        ollama_base_url: ollamaUrl,
      };
      if (apiKey.trim()) patch.google_api_key = apiKey.trim();
      if (cerebrasKey.trim()) patch.cerebras_api_key = cerebrasKey.trim();
      if (customKey.trim()) patch.custom_api_key = customKey.trim();

      const updated = await api.updateSettings(patch);
      setSettings(updated);
      setBackup(updated.backup);
      window.dispatchEvent(new Event("mindvault:settings-changed"));
      setInitialEmbProvider(embProvider);
      setApiKey("");
      setCerebrasKey("");
      setCustomKey("");
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const onReembed = async () => {
    if (!activeWorkspace.id) return;
    setReembedding(true);
    setReembedMsg(null);
    try {
      const r = await api.reembedWorkspace(activeWorkspace.id);
      let msg =
        `Re-embedded ${r.reembedded} document${r.reembedded === 1 ? "" : "s"}` +
        (r.failed ? `, ${r.failed} failed.` : ".");
      if (r.failed && r.errors.length) {
        // Surface the most common reason (often a transient rate limit — just retry).
        const first = r.errors[0];
        const rateLimited = r.errors.some((e) => /429|rate|quota|resource exhausted/i.test(e));
        msg += rateLimited
          ? " Looks like a rate limit — wait a moment and re-embed again to finish the rest."
          : ` First error: ${first}`;
      }
      setReembedMsg(msg);
    } catch (e) {
      setReembedMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setReembedding(false);
    }
  };

  if (loadError) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="max-w-3xl mx-auto px-8 py-10">
          <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
          <div className="mt-6 rounded-2xl border border-destructive/40 bg-destructive/10 p-5 text-sm">
            <div className="flex items-center gap-2 font-medium text-destructive">
              <AlertTriangle className="h-4 w-4" /> Couldn't load settings
            </div>
            <p className="mt-1.5 text-muted-foreground">{loadError}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="h-full grid place-items-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto px-8 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Switch providers live — changes take effect on your next chat or upload. No restart needed.
        </p>

        <ProblemsNotice problems={problems} />

        {/* LLM provider */}
        <section className="mt-8 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Language model</h2>
          <Row title="Provider" desc="Where chat responses are generated">
            <Segmented
              value={llmProvider}
              onChange={setLlmProvider}
              options={["LOCAL", "CEREBRAS", "CUSTOM", "CLOUD"] as const}
              labels={{ LOCAL: "Local (Ollama)", CEREBRAS: "Cerebras", CUSTOM: "Custom", CLOUD: "Cloud (Google)" }}
            />
          </Row>
          {llmProvider === "CLOUD" && (
            <>
              <Row title="Cloud model" desc="Google model name (e.g. gemma-4-31b-it)">
                <Input value={cloudModel} onChange={(e) => setCloudModel(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
              </Row>
              <ContextRow value={cloudCtx} onChange={setCloudCtx} />
            </>
          )}
          {llmProvider === "CEREBRAS" && (
            <>
              <Row title="Cerebras model" desc="Model id from your Cerebras console (e.g. llama-3.3-70b) — must match exactly">
                <Input value={cerebrasModel} onChange={(e) => setCerebrasModel(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
              </Row>
              <Row title="Cerebras API key" desc={hasCerebrasKey ? `Currently set (${cerebrasHint}). Type to replace.` : "Free key at cloud.cerebras.ai — no card needed"}>
                <Input type="password" value={cerebrasKey} onChange={(e) => setCerebrasKey(e.target.value)} placeholder={hasCerebrasKey ? "•••••••••• (unchanged)" : "Paste key"} className="w-64 bg-surface border-border font-mono text-sm" />
              </Row>
              <ContextRow value={cerebrasCtx} onChange={setCerebrasCtx} />
            </>
          )}
          {llmProvider === "CUSTOM" && (
            <>
              <Row title="Endpoint URL" desc="Any OpenAI-compatible /v1 base URL (e.g. https://integrate.api.nvidia.com/v1)">
                <Input value={customBaseUrl} onChange={(e) => setCustomBaseUrl(e.target.value)} placeholder="https://…/v1" className="w-64 bg-surface border-border font-mono text-sm" />
              </Row>
              <Row title="Model" desc="Model id this endpoint expects (e.g. deepseek-ai/deepseek-v4-flash)">
                <Input value={customModel} onChange={(e) => setCustomModel(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
              </Row>
              <Row title="API key" desc={hasCustomKey ? `Currently set (${customHint}). Type to replace.` : "Bearer key for this endpoint (leave blank if none)"}>
                <Input type="password" value={customKey} onChange={(e) => setCustomKey(e.target.value)} placeholder={hasCustomKey ? "•••••••••• (unchanged)" : "Paste key"} className="w-64 bg-surface border-border font-mono text-sm" />
              </Row>
              <ContextRow value={customCtx} onChange={setCustomCtx} />
            </>
          )}
          {llmProvider === "LOCAL" && (
            <>
              <Row title="Local model" desc="Ollama tag served on your machine (e.g. qwen2.5)">
                <Input value={localModel} onChange={(e) => setLocalModel(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
              </Row>
              <ContextRow value={localCtx} onChange={setLocalCtx} />
            </>
          )}
        </section>

        {/* Embedding provider */}
        <section className="mt-6 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Embeddings</h2>
          <Row title="Provider" desc="Where document chunks are vectorized for retrieval">
            <Segmented
              value={embProvider}
              onChange={setEmbProvider}
              options={["LOCAL", "CLOUD"] as const}
              labels={{ LOCAL: "Local (Ollama)", CLOUD: "Cloud (Google)" }}
            />
          </Row>
          {embProvider === "CLOUD" ? (
            <Row title="Cloud model" desc="Google embedding model (768-dim)">
              <Input value={cloudEmbModel} onChange={(e) => setCloudEmbModel(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
            </Row>
          ) : (
            <Row title="Local model" desc="Ollama embedding model (e.g. nomic-embed-text)">
              <Input value={embModel} onChange={(e) => setEmbModel(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
            </Row>
          )}

          {embProviderChanged && (
            <div className="mt-4 rounded-xl border border-caution-foreground/30 bg-caution p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-caution-foreground">
                <AlertTriangle className="h-4 w-4" /> Embedding provider changed
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                Different embedding models produce different vector spaces. Your existing documents were
                embedded with the previous provider, so retrieval may be inaccurate until you re-embed them.
                Save first, then re-embed this workspace.
              </p>
            </div>
          )}

          <div className="mt-4 flex items-center gap-3">
            <button
              type="button"
              onClick={onReembed}
              disabled={reembedding}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs hover:border-primary/40 disabled:opacity-50"
            >
              {reembedding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Re-embed “{activeWorkspace.name}”
            </button>
            {reembedMsg && <span className="text-xs text-muted-foreground">{reembedMsg}</span>}
          </div>
        </section>

        {/* Knowledge / ingestion */}
        <section className="mt-6 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Knowledge</h2>
          <Row title="Context-aware chunks" desc="Summarize each document at upload and attach that context to every chunk — improves cross-document synthesis on large knowledge bases">
            <button
              type="button"
              onClick={() => setIngestSummary((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition ${ingestSummary ? "bg-primary text-primary-foreground border-transparent" : "border-border text-muted-foreground hover:text-foreground"}`}
            >
              {ingestSummary ? "On" : "Off"}
            </button>
          </Row>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            When on, each uploaded document is summarized by the language model and that summary travels with every chunk, so retrieved snippets carry their document-level context. Costs one model call per document at upload — worthwhile for large, varied document sets; unnecessary for small ones. Existing documents are unaffected until re-uploaded.
          </p>
          <Row title="Read scanned PDFs" desc="Let the language model read PDF pages that are pictures: scans, and files where the letters are drawn">
            <button
              type="button"
              aria-pressed={readScans}
              onClick={() => setReadScans((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition ${readScans ? "bg-primary text-primary-foreground border-transparent" : "border-border text-muted-foreground hover:text-foreground"}`}
            >
              {readScans ? "On" : "Off"}
            </button>
          </Row>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            When on, each such page is sent as a picture to the language model chosen above, one call per page. Answers that use these pages say so, because a figure can be misread. When off, these pages are not read.
          </p>
        </section>

        {/* Transcription provider */}
        <section className="mt-6 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Transcription</h2>
          <Row title="Provider" desc="How audio is turned into searchable text">
            <div className="inline-flex flex-wrap gap-0.5 rounded-lg border border-border bg-surface p-0.5">
              {(["LOCAL", "GEMINI", "GROQ", "DEEPGRAM"] as TProvider[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setTranscriptionProvider(opt)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition ${
                    transcriptionProvider === opt
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt === "LOCAL" ? "Local" : opt === "GEMINI" ? "Gemini" : opt === "GROQ" ? "Groq" : "Deepgram"}
                </button>
              ))}
            </div>
          </Row>

          {transcriptionProvider === "LOCAL" && (
            <Row title="Local engine" desc="faster-whisper (tiny/int8) runs on your CPU">
              <span className="text-sm text-muted-foreground font-mono">whisper · tiny</span>
            </Row>
          )}

          {transcriptionProvider === "GEMINI" && (
            <Row title="Gemini model" desc="Audio-capable Flash variant (Flash Lite recommended)">
              <Input value={cloudTranscriptionModel} onChange={(e) => setCloudTranscriptionModel(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
            </Row>
          )}

          {transcriptionProvider === "GROQ" && (
            <>
              <Row title="Groq model" desc="Whisper large-v3 on Groq's fast hardware">
                <Input value={groqModel} onChange={(e) => setGroqModel(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
              </Row>
              <Row title="Groq API key" desc={hasGroqKey ? `Saved (${groqHint}). Enter to replace.` : "Get a free key at console.groq.com"}>
                <Input type="password" value={groqKey} onChange={(e) => setGroqKey(e.target.value)} placeholder={hasGroqKey ? "••••••••" : "gsk_…"} className="w-64 bg-surface border-border font-mono text-sm" />
              </Row>
            </>
          )}

          {transcriptionProvider === "DEEPGRAM" && (
            <>
              <Row title="Deepgram model" desc="Nova-3 — handles large files">
                <Input value={deepgramModel} onChange={(e) => setDeepgramModel(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
              </Row>
              <Row title="Deepgram API key" desc={hasDeepgramKey ? `Saved (${deepgramHint}). Enter to replace.` : "$200 free credit at console.deepgram.com"}>
                <Input type="password" value={deepgramKey} onChange={(e) => setDeepgramKey(e.target.value)} placeholder={hasDeepgramKey ? "••••••••" : "Token…"} className="w-64 bg-surface border-border font-mono text-sm" />
              </Row>
              <Row title="Speaker labels" desc="Diarization — tag who said what">
                <button
                  type="button"
                  onClick={() => setDeepgramDiarize((v) => !v)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition ${deepgramDiarize ? "bg-primary text-primary-foreground border-transparent" : "border-border text-muted-foreground hover:text-foreground"}`}
                >
                  {deepgramDiarize ? "On" : "Off"}
                </button>
              </Row>
            </>
          )}

          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            {transcriptionProvider === "LOCAL"
              ? "Everything is transcribed locally. Best on capable hardware — large media can be slow or heavy on low-RAM machines."
              : transcriptionProvider === "GEMINI"
              ? "Audio is transcribed by Gemini (no local RAM cost). Video, or audio over ~14MB, falls back to local."
              : transcriptionProvider === "GROQ"
              ? "Audio is transcribed by Whisper on Groq — very fast and free for files up to ~10MB. Larger files (or video) fall back to local; use Deepgram for big files."
              : "Audio is transcribed by Deepgram — handles large files and labels speakers. Needs the deepgram-sdk package installed. Video falls back to local."}
          </p>
        </section>

        {/* Credentials / connection */}
        <section className="mt-6 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Connection</h2>
          <Row
            title="Google API key"
            desc={settings.hasGoogleKey ? `Currently set (${settings.googleKeyHint}). Type to replace.` : "Required for cloud LLM / embeddings"}
          >
            <Input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={settings.hasGoogleKey ? "•••••••••• (unchanged)" : "Paste key"}
              className="w-64 bg-surface border-border font-mono text-sm"
            />
          </Row>
          <Row title="Ollama URL" desc="Local server address">
            <Input value={ollamaUrl} onChange={(e) => setOllamaUrl(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
          </Row>
        </section>

        <BackupSettings values={backup} saved={settings.backup} onChange={setBackup} />

        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-4 py-2 text-sm disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            {saved ? "Saved" : "Save changes"}
          </button>
          {saveError ? (
            <span role="alert" className="min-w-0 break-words text-xs text-destructive">Not saved. {saveError}</span>
          ) : (
            <span className="text-xs text-muted-foreground">Applies to your next chat or upload.</span>
          )}
        </div>

        <RecentProblems problems={problems} />
      </div>
    </div>
  );
}
