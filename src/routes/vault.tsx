import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { useDropzone } from "react-dropzone";
import { motion, AnimatePresence } from "framer-motion";
import { FileText, FileAudio, FileVideo, Trash2, Loader2, UploadCloud, CheckCircle2, AlertTriangle, RotateCcw, ChevronRight, Folder, FolderInput, FolderPlus, CheckSquare, Square } from "lucide-react";
import { useMindvault, isBroken, Document, FileKind } from "@/context/MindvaultContext";
import { DocReader, OpenDoc } from "@/components/DocReader";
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
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { fileSize } from "@/lib/file-size";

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

/**
 * Ingest status, made visible. A failed or empty ingest stands out (clay-red /
 * amber) so it's never silent; a healthy document stays quiet and just reports
 * how many passages were indexed. This is how you tell, at a glance, whether an
 * upload actually made it into the vault.
 */
function StatusBadge({ status, chunkCount }: { status: string; chunkCount: number }) {
  const s = (status || "").toLowerCase();
  if (s === "error") {
    return (
      <span className="shrink-0 inline-flex items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
        <AlertTriangle className="h-3 w-3" /> Failed
      </span>
    );
  }
  if (s === "queued" || s === "transcribing" || s === "vectorizing" || s === "processing") {
    return (
      <span className="shrink-0 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> Processing…
      </span>
    );
  }
  if (chunkCount > 0) {
    return (
      <span className="shrink-0 inline-flex items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
        <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
        {chunkCount} {chunkCount === 1 ? "passage" : "passages"}
      </span>
    );
  }
  // status says done but nothing was embedded — the actionable, never-silent case.
  return (
    <span className="shrink-0 inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-500">
      <AlertTriangle className="h-3 w-3" /> No text indexed
    </span>
  );
}

function RepairButton({ doc, onClick }: { doc: Document; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${doc.hasOriginal ? "Read again" : "Choose the file again"}: ${doc.name}`}
      title={doc.hasOriginal ? "MindVault still has this file" : "MindVault does not have this file any more"}
      className="shrink-0 h-8 inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 text-[11px] font-medium hover:border-primary/40 hover:text-primary transition"
    >
      <RotateCcw className="h-3 w-3" /> {doc.hasOriginal ? "Read again" : "Choose file"}
    </button>
  );
}

function DocRow({ doc, folders, onMove, onNewFolder, onDelete, onRepair, selectable, selected, onToggleSelect, onOpen }: {
  doc: Document;
  folders: string[];
  onMove: (id: string, folder: string | null) => void;
  onNewFolder: () => void;
  onDelete: () => void;
  onRepair: () => void;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  onOpen?: () => void;
}) {
  const Icon = iconFor(doc.kind);
  const broken = isBroken(doc);
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      onClick={selectable ? onToggleSelect : undefined}
      className={cn(
        "group flex items-center gap-3 rounded-xl border bg-card px-4 py-3 transition-all",
        selectable ? "cursor-pointer" : "hover:border-primary/40",
        selectable && selected ? "border-primary/60 bg-primary/5" : "border-border",
      )}
    >
      {selectable && (
        selected
          ? <CheckSquare className="h-4 w-4 shrink-0 text-primary" />
          : <Square className="h-4 w-4 shrink-0 text-muted-foreground" />
      )}
      <div className="h-9 w-9 shrink-0 rounded-lg bg-surface border border-border flex items-center justify-center">
        <Icon className="h-4 w-4 text-primary" />
      </div>
      <div
        className={cn("min-w-0 flex-1", !selectable && "cursor-pointer")}
        onClick={selectable ? undefined : onOpen}
      >
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{doc.name}</span>
          <span className="shrink-0 text-[10px] uppercase tracking-wider rounded-full border border-border bg-surface px-2 py-0.5 text-muted-foreground">
            {doc.category}
          </span>
        </div>
        {broken ? (
          <p className="mt-0.5 text-[12px] leading-snug text-destructive">
            {doc.problem ?? "No text was found in this file."}
          </p>
        ) : doc.summary && (
          <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground line-clamp-1">{doc.summary}</p>
        )}
      </div>
      <StatusBadge status={doc.status} chunkCount={doc.chunkCount} />
      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
        {fileSize(doc.size)}
      </span>
      {!selectable && (
        <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Move ${doc.name} to a folder`}
            title="Move to folder"
            className="shrink-0 h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 data-[state=open]:text-primary data-[state=open]:bg-primary/10 transition"
          >
            <FolderInput className="h-3.5 w-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Move to folder</DropdownMenuLabel>
          {folders.filter((f) => f !== doc.folder).map((f) => (
            <DropdownMenuItem key={f} onClick={() => onMove(doc.id, f)} className="gap-2">
              <Folder className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="truncate">{f}</span>
            </DropdownMenuItem>
          ))}
          {doc.folder && (
            <DropdownMenuItem onClick={() => onMove(doc.id, null)} className="gap-2 text-muted-foreground">
              <FolderInput className="h-3.5 w-3.5" />
              <span className="truncate">Remove from “{doc.folder}”</span>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onNewFolder} className="gap-2">
            <FolderPlus className="h-3.5 w-3.5" />
            New folder…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {broken && (
        <RepairButton doc={doc} onClick={onRepair} />
      )}
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Delete ${doc.name}`}
        className="shrink-0 h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 focus:opacity-100 transition"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
        </>
      )}
    </motion.div>
  );
}

function VaultPage() {
  const { documents, deleteDocument, repairDocument, readAgain, enqueueFiles, moveDocument, moveDocuments, deleteDocuments } = useMindvault();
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
  const [openDoc, setOpenDoc] = useState<OpenDoc | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  // New-folder dialog target: the ids to move + a label for the prompt text.
  const [newFolderTarget, setNewFolderTarget] = useState<{ ids: string[]; label: string } | null>(null);
  const [newFolderName, setNewFolderName] = useState("");

  // Distinct folders currently in use — drives the move menu and section order.
  const folders = useMemo(() => {
    const s = new Set<string>();
    for (const d of documents) if (d.folder) s.add(d.folder);
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [documents]);

  // Group documents by folder: named folders alphabetically, "Unfiled" last.
  // \u0000 is the unfiled key — it can't collide with a real (trimmed) name.
  const UNFILED = "\u0000";
  const groups = useMemo(() => {
    const map = new Map<string, Document[]>();
    for (const d of documents) {
      const key = d.folder || UNFILED;
      const arr = map.get(key);
      if (arr) arr.push(d);
      else map.set(key, [d]);
    }
    const ordered = Array.from(map.keys())
      .filter((k) => k !== UNFILED)
      .sort((a, b) => a.localeCompare(b));
    if (map.has(UNFILED)) ordered.push(UNFILED);
    return ordered.map((key) => ({
      key,
      label: key === UNFILED ? "Unfiled" : key,
      docs: map.get(key)!,
    }));
  }, [documents]);

  const toggleCollapse = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // ---- multi-select ----
  const selectedIds = Array.from(selected);
  const toggleSelect = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const exitSelect = () => {
    setSelectMode(false);
    setSelected(new Set());
  };
  const batchMoveTo = (folder: string | null) => {
    if (selectedIds.length) moveDocuments(selectedIds, folder);
    exitSelect();
  };
  const rereadable = documents.filter((d) => selected.has(d.id) && d.hasOriginal);
  const batchReadAgain = () => {
    void readAgain(rereadable.map((d) => d.id));
    exitSelect();
  };
  const batchDelete = () => {
    if (selectedIds.length) deleteDocuments(selectedIds);
    setConfirmBatchDelete(false);
    exitSelect();
  };

  // ---- new-folder dialog (works for one row OR the whole selection) ----
  const openNewFolder = (d: Document) => {
    setNewFolderName("");
    setNewFolderTarget({ ids: [d.id], label: d.name });
  };
  const openNewFolderBatch = () => {
    setNewFolderName("");
    const n = selectedIds.length;
    setNewFolderTarget({ ids: selectedIds, label: `${n} file${n === 1 ? "" : "s"}` });
  };
  const submitNewFolder = () => {
    if (newFolderTarget && newFolderName.trim()) {
      moveDocuments(newFolderTarget.ids, newFolderName.trim());
      if (selectMode) exitSelect();
    }
    setNewFolderTarget(null);
  };

  // Repair: read a broken document again under the same id, so its folder and the answers that
  // cite it stay. Without the kept file, the person chooses it again.
  const repairInputRef = useRef<HTMLInputElement>(null);
  const repairTargetRef = useRef<string | null>(null);
  const repair = (d: Document) => {
    if (d.hasOriginal) return void readAgain([d.id]);
    repairTargetRef.current = d.id;
    repairInputRef.current?.click();
  };
  const onRepairChosen = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && repairTargetRef.current) void repairDocument(repairTargetRef.current, file);
    repairTargetRef.current = null;
    e.target.value = ""; // allow re-picking the same filename later
  };
  const broken = documents.filter(isBroken);
  const repairable = broken.filter((d) => d.hasOriginal);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto px-8 py-10">
        <input
          ref={repairInputRef}
          type="file"
          className="hidden"
          onChange={onRepairChosen}
          accept=".pdf,.docx,.pptx,.xlsx,.csv,.json,.rtf,.txt,.md,.png,.jpg,.jpeg,.webp,.gif,.mp3,.wav,.m4a,.mp4,.mov"
        />
        <h1 className="font-serif text-3xl font-medium tracking-tight">Documents Vault</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Files are transcribed, chunked and embedded. Original files are kept on the MindVault server so spreadsheets can be queried exactly, and are removed when you delete the document. With a cloud model, text is sent to that provider.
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

        {broken.length > 0 && (
          <div role="status" className="mt-6 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <p className="flex items-center gap-2 text-sm font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
                Answers can't use {broken.length === 1 ? "1 file" : `${broken.length} files`} in this workspace
              </p>
              {repairable.length > 1 && (
                <button
                  type="button"
                  onClick={() => void readAgain(repairable.map((d) => d.id))}
                  className="shrink-0 rounded-md border border-border bg-card px-2.5 py-1.5 text-[11px] font-medium hover:border-primary/40 hover:text-primary transition"
                >
                  Read {repairable.length} files again
                </button>
              )}
            </div>
            <ul className="mt-2 max-h-72 divide-y divide-border overflow-y-auto">
              {broken.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2">
                  <div className="min-w-[12rem] flex-1">
                    <p className="truncate text-[13px]" title={d.name}>{d.name}</p>
                    <p className="text-xs leading-snug text-muted-foreground">
                      {d.problem ?? "No text was found in this file."}
                      {!d.hasOriginal && " MindVault does not have the file itself any more."}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <RepairButton doc={d} onClick={() => repair(d)} />
                    <button
                      type="button"
                      onClick={() => setPendingDelete(d)}
                      aria-label={`Delete ${d.name}`}
                      className="h-8 rounded-md px-2 text-[11px] font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-10">
          <div className="flex items-center justify-between mb-3 gap-3">
            <h2 className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground shrink-0">
              In this workspace
            </h2>
            {!selectMode ? (
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {documents.length} {documents.length === 1 ? "document" : "documents"}
                </span>
                {documents.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectMode(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition"
                  >
                    <CheckSquare className="h-3.5 w-3.5" /> Select
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap justify-end">
                <span className="text-[11px] text-muted-foreground tabular-nums">{selected.size} selected</span>
                <button
                  type="button"
                  onClick={() => setSelected(new Set(documents.map((d) => d.id)))}
                  className="text-[11px] text-muted-foreground hover:text-foreground transition"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setSelected(new Set())}
                  className="text-[11px] text-muted-foreground hover:text-foreground transition"
                >
                  None
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={selected.size === 0}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] font-medium hover:border-primary/40 disabled:opacity-40 disabled:pointer-events-none transition"
                    >
                      <FolderInput className="h-3.5 w-3.5" /> Move to…
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
                      Move {selected.size} file{selected.size === 1 ? "" : "s"} to
                    </DropdownMenuLabel>
                    {folders.map((f) => (
                      <DropdownMenuItem key={f} onClick={() => batchMoveTo(f)} className="gap-2">
                        <Folder className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="truncate">{f}</span>
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuItem onClick={() => batchMoveTo(null)} className="gap-2 text-muted-foreground">
                      <FolderInput className="h-3.5 w-3.5" />
                      Unfile (remove from folder)
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={openNewFolderBatch} className="gap-2">
                      <FolderPlus className="h-3.5 w-3.5" />
                      New folder…
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <button
                  type="button"
                  disabled={rereadable.length === 0}
                  onClick={batchReadAgain}
                  title="Read the kept files again, for example after an update"
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] font-medium hover:border-primary/40 disabled:opacity-40 disabled:pointer-events-none transition"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Read again
                </button>
                <button
                  type="button"
                  disabled={selected.size === 0}
                  onClick={() => setConfirmBatchDelete(true)}
                  className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-[11px] font-medium text-destructive hover:bg-destructive/20 disabled:opacity-40 disabled:pointer-events-none transition"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
                <button
                  type="button"
                  onClick={exitSelect}
                  className="text-[11px] font-medium text-muted-foreground hover:text-foreground transition"
                >
                  Done
                </button>
              </div>
            )}
          </div>

          {documents.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-10 text-center">
              <Loader2 className="mx-auto h-5 w-5 text-muted-foreground/50 mb-2" />
              <div className="text-sm font-medium">No documents yet</div>
              <div className="text-xs text-muted-foreground mt-1">
                Drop files above — they'll appear here once ingested.
              </div>
            </div>
          ) : folders.length === 0 ? (
            // No folders yet — flat list (keeps things calm until you make one).
            <div className="space-y-2">
              <AnimatePresence initial={false}>
                {documents.map((d) => (
                  <DocRow
                    key={d.id}
                    doc={d}
                    folders={folders}
                    onMove={moveDocument}
                    onNewFolder={() => openNewFolder(d)}
                    onDelete={() => setPendingDelete(d)}
                    onRepair={() => repair(d)}
                    selectable={selectMode}
                    selected={selected.has(d.id)}
                    onToggleSelect={() => toggleSelect(d.id)}
                    onOpen={() => setOpenDoc({ documentId: d.id, filename: d.name })}
                  />
                ))}
              </AnimatePresence>
            </div>
          ) : (
            // Grouped by folder, collapsible, with an "Unfiled" bucket last.
            <div className="space-y-5">
              {groups.map((g) => {
                const isCollapsed = collapsed.has(g.key);
                return (
                  <div key={g.key}>
                    <button
                      type="button"
                      onClick={() => toggleCollapse(g.key)}
                      className="w-full flex items-center gap-2 px-1 py-1.5 text-left rounded-md hover:bg-surface/60 transition"
                    >
                      <ChevronRight className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform", !isCollapsed && "rotate-90")} />
                      <Folder className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="text-sm font-medium">{g.label}</span>
                      <span className="text-[11px] text-muted-foreground tabular-nums">{g.docs.length}</span>
                    </button>
                    {!isCollapsed && (
                      <div className="mt-2 space-y-2 pl-1">
                        <AnimatePresence initial={false}>
                          {g.docs.map((d) => (
                            <DocRow
                              key={d.id}
                              doc={d}
                              folders={folders}
                              onMove={moveDocument}
                              onNewFolder={() => openNewFolder(d)}
                              onDelete={() => setPendingDelete(d)}
                              onRepair={() => repair(d)}
                              selectable={selectMode}
                              selected={selected.has(d.id)}
                              onToggleSelect={() => toggleSelect(d.id)}
                              onOpen={() => setOpenDoc({ documentId: d.id, filename: d.name })}
                            />
                          ))}
                        </AnimatePresence>
                      </div>
                    )}
                  </div>
                );
              })}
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

      <AlertDialog open={confirmBatchDelete} onOpenChange={(open) => !open && setConfirmBatchDelete(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {selected.size} document{selected.size === 1 ? "" : "s"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              The selected file{selected.size === 1 ? "" : "s"} and all their embedded chunks will be
              permanently removed from this workspace's knowledge base. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={batchDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete {selected.size}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={newFolderTarget !== null} onOpenChange={(open) => !open && setNewFolderTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move to a new folder</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{newFolderTarget?.label}</span> will be filed under the
              folder name you choose. Folders are created just by naming them, and disappear once empty.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <input
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && newFolderName.trim()) submitNewFolder();
            }}
            placeholder="e.g. Contracts, Research, 2026"
            className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary/50"
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={submitNewFolder} disabled={!newFolderName.trim()}>
              Move
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DocReader doc={openDoc} onClose={() => setOpenDoc(null)} />
    </div>
  );
}
