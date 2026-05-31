import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useDropzone } from "react-dropzone";
import { motion, AnimatePresence } from "framer-motion";
import { FileText, FileAudio, FileVideo, Trash2, Loader2, UploadCloud } from "lucide-react";
import { useMindvault, Document, FileKind } from "@/context/MindvaultContext";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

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

function iconFor(k: FileKind) {
  if (k === "audio") return FileAudio;
  if (k === "video") return FileVideo;
  return FileText;
}

function DocRow({ doc, onDelete }: { doc: Document; onDelete: () => void }) {
  const Icon = iconFor(doc.kind);
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      className="group flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 hover:border-primary/40 transition-all"
    >
      <div className="h-9 w-9 shrink-0 rounded-lg bg-surface border border-border flex items-center justify-center">
        <Icon className="h-4 w-4 text-primary" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{doc.name}</span>
          <span className="shrink-0 text-[10px] uppercase tracking-wider rounded-full border border-border bg-surface px-2 py-0.5 text-muted-foreground">
            {doc.category}
          </span>
        </div>
        {doc.summary && (
          <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground line-clamp-1">{doc.summary}</p>
        )}
      </div>
      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
        {(doc.size / 1024).toFixed(0)} KB
      </span>
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Delete ${doc.name}`}
        className="shrink-0 h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 focus:opacity-100 transition"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </motion.div>
  );
}

function VaultPage() {
  const { documents, deleteDocument, enqueueFiles } = useMindvault();
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: (files) => enqueueFiles(files),
    accept: {
      "application/pdf": [".pdf"],
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
      "application/vnd.openxmlformats-officedocument.presentationml.presentation": [".pptx"],
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
      "text/csv": [".csv"],
      "application/json": [".json"],
      "application/rtf": [".rtf"],
      "text/plain": [".txt", ".md"],
      "image/*": [".png", ".jpg", ".jpeg", ".webp", ".gif"],
      "audio/*": [".mp3", ".wav", ".m4a"],
      "video/*": [".mp4", ".mov"],
    },
  });
  const [pendingDelete, setPendingDelete] = useState<Document | null>(null);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto px-8 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Documents Vault</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Files are transcribed, chunked, embedded, then their originals are unlinked from disk for maximum privacy.
        </p>

        <div
          {...getRootProps()}
          className={cn(
            "mt-8 rounded-2xl border border-dashed border-border bg-surface/40 px-6 py-8 text-center cursor-pointer transition-all",
            isDragActive && "border-foreground/40 bg-accent/30",
          )}
        >
          <input {...getInputProps()} />
          <UploadCloud className="mx-auto h-7 w-7 text-muted-foreground mb-2" />
          <div className="text-sm font-medium">{isDragActive ? "Drop to ingest" : "Drop files or click to browse"}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">PDF · DOCX · PPTX · XLSX · IMG · TXT · MD · MP3 · MP4</div>
        </div>

        <div className="mt-10">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
              In this workspace
            </h2>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {documents.length} {documents.length === 1 ? "document" : "documents"}
            </span>
          </div>

          {documents.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-10 text-center">
              <Loader2 className="mx-auto h-5 w-5 text-muted-foreground/50 mb-2" />
              <div className="text-sm font-medium">No documents yet</div>
              <div className="text-xs text-muted-foreground mt-1">
                Drop files above — they'll appear here once ingested.
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <AnimatePresence initial={false}>
                {documents.map((d) => (
                  <DocRow key={d.id} doc={d} onDelete={() => setPendingDelete(d)} />
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>

      <AlertDialog open={pendingDelete !== null} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this document?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{pendingDelete?.name}</span> and its embedded
              chunks will be permanently removed from this workspace's knowledge base. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingDelete) deleteDocument(pendingDelete.id);
                setPendingDelete(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
