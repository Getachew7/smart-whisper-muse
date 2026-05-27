import { useDropzone } from "react-dropzone";
import { motion, AnimatePresence } from "framer-motion";
import { FileText, FileAudio, FileVideo, UploadCloud, CheckCircle2, Loader2 } from "lucide-react";
import { useMindvault, FileKind, UploadStatus } from "@/context/MindvaultContext";
import { cn } from "@/lib/utils";

function iconFor(kind: FileKind) {
  if (kind === "audio") return FileAudio;
  if (kind === "video") return FileVideo;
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

export function UploadVault({ compact = false }: { compact?: boolean }) {
  const { uploads, enqueueFiles } = useMindvault();

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: (files) => enqueueFiles(files),
    accept: {
      "application/pdf": [".pdf"],
      "text/plain": [".txt", ".md"],
      "audio/*": [".mp3", ".wav", ".m4a"],
      "video/*": [".mp4", ".mov"],
    },
  });

  return (
    <div className={cn("flex flex-col h-full gap-4", compact && "gap-3")}>
      <div>
        <h3 className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-medium mb-3">Ingestion Vault</h3>
        <div
          {...getRootProps()}
          className={cn(
            "relative rounded-2xl border border-dashed border-border bg-surface/50 p-6 text-center cursor-pointer transition-all duration-300 group",
            isDragActive && "border-primary scale-[1.02] shadow-glow bg-accent/30",
          )}
        >
          <input {...getInputProps()} />
          <motion.div
            animate={isDragActive ? { scale: 1.1, rotate: 6 } : { scale: 1, rotate: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 18 }}
            className="mx-auto mb-3 h-12 w-12 rounded-xl bg-gradient-violet/20 border border-primary/30 flex items-center justify-center"
          >
            <UploadCloud className="h-6 w-6 text-primary" />
          </motion.div>
          <div className="text-sm font-medium">{isDragActive ? "Drop to ingest" : "Drop files or click to browse"}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">PDF · TXT · MD · MP3 · WAV · MP4 · MOV</div>

          <div className="mt-4 flex items-center justify-center gap-2">
            {[FileText, FileAudio, FileVideo].map((Icon, i) => (
              <div key={i} className="h-7 w-7 rounded-md bg-surface border border-border flex items-center justify-center text-muted-foreground">
                <Icon className="h-3.5 w-3.5" />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col">
        <h3 className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-medium mb-3">
          Upload Queue {uploads.length > 0 && <span className="ml-1 text-primary">({uploads.length})</span>}
        </h3>

        <div className="flex-1 overflow-y-auto -mr-2 pr-2 space-y-2">
          <AnimatePresence initial={false}>
            {uploads.length === 0 && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-xs text-muted-foreground rounded-xl border border-dashed border-border/60 px-4 py-6 text-center"
              >
                Idle. Drop files above to start the pipeline.
              </motion.div>
            )}

            {uploads.map((u) => {
              const Icon = iconFor(u.kind);
              const done = u.status === "success";
              return (
                <motion.div
                  key={u.id}
                  layout
                  initial={{ opacity: 0, y: -8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, x: 20 }}
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  className="rounded-xl border border-border bg-card p-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="h-9 w-9 rounded-lg bg-surface border border-border flex items-center justify-center shrink-0">
                      <Icon className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-medium truncate">{u.name}</div>
                        <div className="text-[10px] text-muted-foreground tabular-nums shrink-0">{formatSize(u.size)}</div>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        {done ? (
                          <CheckCircle2 className="h-3 w-3 text-primary" />
                        ) : (
                          <Loader2 className="h-3 w-3 text-primary animate-spin" />
                        )}
                        <span className="text-[11px] text-muted-foreground">{statusLabel(u.status)}</span>
                      </div>
                      <div className="mt-2 h-1 w-full rounded-full bg-secondary overflow-hidden">
                        <motion.div
                          animate={{ width: `${u.progress}%` }}
                          transition={{ duration: 0.6, ease: "easeOut" }}
                          className="h-full bg-gradient-violet"
                        />
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
