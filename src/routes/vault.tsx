import { createFileRoute } from "@tanstack/react-router";
import { UploadVault } from "@/components/UploadVault";

export const Route = createFileRoute("/vault")({
  head: () => ({
    meta: [
      { title: "Documents Vault — MINDVAULT" },
      { name: "description", content: "Drag, drop, and watch files get transcribed and vectorized into your private knowledge base." },
      { property: "og:title", content: "Documents Vault — MINDVAULT" },
      { property: "og:description", content: "Premium drag-and-drop ingestion for documents, audio, and video." },
    ],
  }),
  component: VaultPage,
});

function VaultPage() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto px-8 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Documents Vault</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Files are transcribed, chunked, embedded, then their originals are unlinked from disk for maximum privacy.
        </p>
        <div className="mt-8">
          <UploadVault />
        </div>
      </div>
    </div>
  );
}
