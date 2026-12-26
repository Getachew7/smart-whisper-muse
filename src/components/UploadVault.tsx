import { useDropzone } from "react-dropzone";
import { motion, AnimatePresence } from "framer-motion";
import {
  FileText, FileAudio, FileVideo, FileImage, UploadCloud, CheckCircle2, Loader2,
  PanelRightClose, FolderClosed, ChevronRight,
} from "lucide-react";
import { useState } from "react";
import { useMindvault, FileKind, UploadStatus, Document, isBroken } from "@/context/MindvaultContext";
import { DocReader, OpenDoc } from "@/components/DocReader";
import { cn } from "@/lib/utils";

function iconFor(kind: FileKind) {
  if (kind === "audio") return FileAudio;
  if (kind === "video") return FileVideo;
  if (kind === "image") return FileImage;
  return FileText;
}

function statusLabel(s: UploadStatus) {
  return {
    queued: "Queued",
    transcribing: "Transcribing Audio",
    vectorizing: "Vectorizing Text",
    success: "Success",
    error: "Failed",
  }[s];
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

/* ---------------------------------------------------------------------------
   Collapsed rail — a slim strip with a files icon. Click to expand.
--------------------------------------------------------------------------- */
function CollapsedRail({ onToggle, fileCount, activeUploads }: {
  onToggle: () => void; fileCount: number; activeUploads: number;
}) {
  return (
    <div className="h-full flex flex-col items-center gap-3 py-4">
      <button
        type="button"
        onClick={onToggle}
        title="Show files"
        className="relative h-9 w-9 rounded-lg bg-surface border border-border hover:bg-surface-hover flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
      >
        <FolderClosed className="h-4 w-4" />
        {fileCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-muted text-[10px] font-medium text-foreground border border-border flex items-center justify-center tabular-nums">
            {fileCount}
          </span>
        )}
      </button>
      {activeUploads > 0 && (
        <span className="thinking-dots flex-col gap-1" title={`${activeUploads} uploading`}>
          <Loader2 className="h-3.5 w-3.5 text-muted-foreground animate-spin" />
        </span>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   A single file row in the "Files in this chat" list.
--------------------------------------------------------------------------- */
function FileRow({ doc, onOpen }: { doc: Document; onOpen?: () => void }) {
  const Icon = iconFor(doc.kind);
  return (
    <div
      onClick={onOpen}
      className="group flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-surface-hover transition-colors"
    >
      <div className="h-8 w-8 rounded-md bg-surface border border-border flex items-center justify-center shrink-0">
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] text-foreground/90 truncate">{doc.name}</div>
        {isBroken(doc) ? (
          <div className="text-[10px] text-destructive" title={doc.problem ?? undefined}>Answers can't use this file</div>
        ) : (
          <div className="text-[10px] text-muted-foreground">{formatSize(doc.size)}</div>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Expanded rail — files list + dropzone + active queue.
--------------------------------------------------------------------------- */
export function UploadVault({
  collapsed = false,
  onToggle,
}: {
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  const { uploads, enqueueFiles, documents } = useMindvault();
  const [openDoc, setOpenDoc] = useState<OpenDoc | null>(null);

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

  const activeUploads = uploads.filter((u) => u.status !== "success" && u.status !== "error").length;

  if (collapsed) {
    return (
      <CollapsedRail
        onToggle={() => onToggle?.()}
        fileCount={documents.length}
        activeUploads={activeUploads}
      />
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header with collapse control */}
      <div className="flex items-center justify-between mb-3 shrink-0">
        <h3 className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-medium">
          Files in this chat
          {documents.length > 0 && <span className="ml-1.5 text-muted-foreground/70">{documents.length}</span>}
        </h3>
        <button
          type="button"
          onClick={() => onToggle?.()}
          title="Hide panel"
          className="h-7 w-7 rounded-md hover:bg-surface-hover flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
        >
          <PanelRightClose className="h-4 w-4" />
        </button>
      </div>

      {/* File list (scrolls) */}
      <div className="flex-1 min-h-0 overflow-y-auto -mr-2 pr-1.5">
        {documents.length === 0 ? (
          <div className="text-xs text-muted-foreground rounded-xl border border-dashed border-border/60 px-4 py-6 text-center">
            No files yet. Add some below.
          </div>
        ) : (
          <div className="space-y-0.5">
            {documents.map((d) => <FileRow key={d.id} doc={d} onOpen={() => setOpenDoc({ documentId: d.id, filename: d.name })} />)}
          </div>
        )}

        {/* Active uploads in progress */}
        {uploads.length > 0 && (
          <div className="mt-4">
            <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70 mb-2 px-1">
              Processing
            </div>
            <div className="space-y-2">
              <AnimatePresence initial={false}>
                {uploads.map((u) => {
                  const Icon = iconFor(u.kind);
                  const done = u.status === "success";
                  const failed = u.status === "error";
                  return (
                    <motion.div
                      key={u.id}
                      layout
                      initial={{ opacity: 0, y: -8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: 20 }}
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                      className="rounded-xl border border-border bg-card p-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="h-8 w-8 rounded-md bg-surface border border-border flex items-center justify-center shrink-0">
                          <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] truncate">{u.name}</div>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            {done ? (
                              <CheckCircle2 className="h-3 w-3 text-source-foreground" />
                            ) : failed ? (
                              <span className="h-3 w-3 rounded-full bg-destructive/70 shrink-0" />
                            ) : (
                              <Loader2 className="h-3 w-3 text-muted-foreground animate-spin" />
                            )}
                            <span className="text-[11px] text-muted-foreground">{statusLabel(u.status)}</span>
                          </div>
                          {!done && !failed && (
                            <div className="mt-1.5 h-1 w-full rounded-full bg-secondary overflow-hidden">
                              <motion.div
                                animate={{ width: `${u.progress}%` }}
                                transition={{ duration: 0.6, ease: "easeOut" }}
                                className="h-full bg-muted-foreground/50"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </div>
        )}
      </div>

      {/* Dropzone pinned at the bottom */}
      <div
        {...getRootProps()}
        className={cn(
          "mt-3 shrink-0 rounded-xl border border-dashed border-border bg-surface/40 px-4 py-4 text-center cursor-pointer transition-all group",
          isDragActive && "border-foreground/40 bg-accent/30",
        )}
      >
        <input {...getInputProps()} />
        <div className="flex items-center justify-center gap-2 text-muted-foreground">
          <UploadCloud className="h-4 w-4" />
          <span className="text-[13px]">{isDragActive ? "Drop to add" : "Add files"}</span>
        </div>
        <div className="mt-1 text-[10px] text-muted-foreground/70">PDF · DOCX · PPTX · XLSX · IMG · TXT · MD · MP3 · MP4</div>
      </div>

      <DocReader doc={openDoc} onClose={() => setOpenDoc(null)} />
    </div>
  );
}
