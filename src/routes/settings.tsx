import { createFileRoute } from "@tanstack/react-router";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — MINDVAULT" },
      { name: "description", content: "Configure your local model, embedding backend, and ingestion preferences." },
      { property: "og:title", content: "Settings — MINDVAULT" },
      { property: "og:description", content: "Tune your private knowledge OS." },
    ],
  }),
  component: SettingsPage,
});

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
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto px-8 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Local-first defaults. Edit and we'll persist to your machine.</p>

        <section className="mt-8 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Model</h2>
          <Row title="Inference model" desc="Ollama tag served on localhost:11434">
            <Input defaultValue="gemma4:31b-cloud" className="w-64 bg-surface border-border" />
          </Row>
          <Row title="Embedding model" desc="Used for chunk vectorization">
            <Input defaultValue="nomic-embed-text" className="w-64 bg-surface border-border" />
          </Row>
          <Row title="Top-K retrieval" desc="Number of chunks injected into context">
            <Input type="number" defaultValue={4} className="w-24 bg-surface border-border" />
          </Row>
        </section>

        <section className="mt-6 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Privacy</h2>
          <Row title="Auto-delete originals" desc="Unlink raw files after embedding completes">
            <Switch defaultChecked />
          </Row>
          <Row title="Telemetry" desc="Anonymous usage stats">
            <Switch />
          </Row>
        </section>

        <section className="mt-6 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Transcription</h2>
          <Row title="Whisper model" desc="Faster-Whisper variant (CPU int8)">
            <Input defaultValue="tiny" className="w-32 bg-surface border-border" />
          </Row>
          <Label className="block mt-4 text-xs text-muted-foreground">
            Inbox path: <code className="font-mono text-foreground">~/SmartAssistantWeb/Inbox</code>
          </Label>
        </section>
      </div>
    </div>
  );
}
