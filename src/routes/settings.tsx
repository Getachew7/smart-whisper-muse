import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AlertTriangle, Check, Loader2, RefreshCw, Save } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import * as api from "@/lib/api/mindvault";
import type { ApiSettings, SettingsPatch } from "@/lib/api/mindvault";
import { useMindvault } from "@/context/MindvaultContext";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — MINDVAULT" },
      { name: "description", content: "Configure your LLM and embedding providers — local or cloud." },
      { property: "og:title", content: "Settings — MINDVAULT" },
      { property: "og:description", content: "Tune your private knowledge OS." },
    ],
  }),
  component: SettingsPage,
});

type Provider = "CLOUD" | "LOCAL";

function Segmented({
  value,
  onChange,
}: {
  value: Provider;
  onChange: (v: Provider) => void;
}) {
  return (
    <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
      {(["LOCAL", "CLOUD"] as Provider[]).map((opt) => (
        <button
          key={opt}
          type="button"
          onClick={() => onChange(opt)}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition ${
            value === opt
              ? "bg-gradient-violet text-primary-foreground shadow-glow"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {opt === "LOCAL" ? "Local (Ollama)" : "Cloud (Google)"}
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

function SettingsPage() {
  const { activeWorkspace } = useMindvault();
  const [settings, setSettings] = useState<ApiSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // editable fields
  const [llmProvider, setLlmProvider] = useState<Provider>("CLOUD");
  const [cloudModel, setCloudModel] = useState("");
  const [localModel, setLocalModel] = useState("");
  const [embProvider, setEmbProvider] = useState<Provider>("LOCAL");
  const [cloudEmbModel, setCloudEmbModel] = useState("");
  const [embModel, setEmbModel] = useState("");
  const [ollamaUrl, setOllamaUrl] = useState("");
  const [apiKey, setApiKey] = useState(""); // blank = leave unchanged

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reembedding, setReembedding] = useState(false);
  const [reembedMsg, setReembedMsg] = useState<string | null>(null);

  // initial embedding provider, to detect a change on save
  const [initialEmbProvider, setInitialEmbProvider] = useState<Provider>("LOCAL");

  useEffect(() => {
    (async () => {
      try {
        const s = await api.getSettings();
        setSettings(s);
        setLlmProvider((s.llmProvider as Provider) ?? "CLOUD");
        setCloudModel(s.cloudModel);
        setLocalModel(s.localModel);
        setEmbProvider((s.embeddingProvider as Provider) ?? "LOCAL");
        setInitialEmbProvider((s.embeddingProvider as Provider) ?? "LOCAL");
        setCloudEmbModel(s.cloudEmbeddingModel);
        setEmbModel(s.embeddingModel);
        setOllamaUrl(s.ollamaBaseUrl);
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  const embProviderChanged = embProvider !== initialEmbProvider;

  const onSave = async () => {
    setSaving(true);
    setSaved(false);
    try {
      const patch: SettingsPatch = {
        llm_provider: llmProvider,
        cloud_model: cloudModel,
        local_model: localModel,
        embedding_provider: embProvider,
        cloud_embedding_model: cloudEmbModel,
        embedding_model: embModel,
        ollama_base_url: ollamaUrl,
      };
      if (apiKey.trim()) patch.google_api_key = apiKey.trim();

      const updated = await api.updateSettings(patch);
      setSettings(updated);
      setInitialEmbProvider(embProvider);
      setApiKey("");
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      setReembedMsg(e instanceof Error ? e.message : String(e));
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
      setReembedMsg(
        `Re-embedded ${r.reembedded} document${r.reembedded === 1 ? "" : "s"}` +
          (r.failed ? `, ${r.failed} failed.` : "."),
      );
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
            <p className="mt-1.5 text-muted-foreground">Is the backend running on its port?</p>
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

        {/* LLM provider */}
        <section className="mt-8 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Language model</h2>
          <Row title="Provider" desc="Where chat responses are generated">
            <Segmented value={llmProvider} onChange={setLlmProvider} />
          </Row>
          {llmProvider === "CLOUD" ? (
            <Row title="Cloud model" desc="Google model name (e.g. gemma-4-31b-it)">
              <Input value={cloudModel} onChange={(e) => setCloudModel(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
            </Row>
          ) : (
            <Row title="Local model" desc="Ollama tag served on your machine (e.g. qwen2.5)">
              <Input value={localModel} onChange={(e) => setLocalModel(e.target.value)} className="w-64 bg-surface border-border font-mono text-sm" />
            </Row>
          )}
        </section>

        {/* Embedding provider */}
        <section className="mt-6 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Embeddings</h2>
          <Row title="Provider" desc="Where document chunks are vectorized for retrieval">
            <Segmented value={embProvider} onChange={setEmbProvider} />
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
            <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-amber-300">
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

        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-violet text-primary-foreground shadow-glow px-4 py-2 text-sm disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            {saved ? "Saved" : "Save changes"}
          </button>
          <span className="text-xs text-muted-foreground">Applies to your next chat or upload.</span>
        </div>
      </div>
    </div>
  );
}
