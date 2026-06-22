import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  MessageSquare,
  Database,
  ScrollText,
  History,
  FolderUp,
  BarChart3,
  Settings,
  Layers,
  MessagesSquare,
  FileText,
} from "lucide-react";
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
} from "@/components/ui/command";
import { useMindvault } from "@/context/MindvaultContext";
import { DocReader, OpenDoc } from "@/components/DocReader";

const ROUTES = [
  { label: "Chat", to: "/", icon: MessageSquare },
  { label: "Knowledge Base", to: "/knowledge", icon: Database },
  { label: "Ledger", to: "/ledger", icon: ScrollText },
  { label: "Timeline", to: "/timeline", icon: History },
  { label: "Documents Vault", to: "/vault", icon: FolderUp },
  { label: "Analytics", to: "/analytics", icon: BarChart3 },
  { label: "Settings", to: "/settings", icon: Settings },
] as const;

export function CommandPalette() {
  const navigate = useNavigate();
  const {
    workspaces,
    threads,
    documents,
    activeWorkspace,
    setActiveWorkspace,
    setActiveThread,
  } = useMindvault();
  const [open, setOpen] = useState(false);
  const [openDoc, setOpenDoc] = useState<OpenDoc | null>(null);

  // ⌘K / Ctrl+K toggles the palette anywhere in the app
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  const wsThreads = threads.filter((t) => t.workspaceId === activeWorkspace.id);

  return (
    <>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Jump to a page, workspace, thread, or document…" />
        <CommandList>
          <CommandEmpty>No matches.</CommandEmpty>

          <CommandGroup heading="Go to">
            {ROUTES.map((r) => (
              <CommandItem
                key={r.to}
                value={`page ${r.label}`}
                onSelect={() => run(() => navigate({ to: r.to }))}
              >
                <r.icon className="mr-2 h-4 w-4 text-muted-foreground" />
                {r.label}
              </CommandItem>
            ))}
          </CommandGroup>

          {workspaces.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Workspaces">
                {workspaces.map((w) => (
                  <CommandItem
                    key={w.id}
                    value={`workspace ${w.name} ${w.id}`}
                    onSelect={() =>
                      run(() => {
                        setActiveWorkspace(w);
                        navigate({ to: "/" });
                      })
                    }
                  >
                    <Layers className="mr-2 h-4 w-4 text-muted-foreground" />
                    <span className="truncate">{w.name}</span>
                    {w.id === activeWorkspace.id && (
                      <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">
                        current
                      </span>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}

          {wsThreads.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Threads">
                {wsThreads.slice(0, 50).map((t) => (
                  <CommandItem
                    key={t.id}
                    value={`thread ${t.title} ${t.id}`}
                    onSelect={() =>
                      run(() => {
                        setActiveThread(t.id);
                        navigate({ to: "/" });
                      })
                    }
                  >
                    <MessagesSquare className="mr-2 h-4 w-4 text-muted-foreground" />
                    <span className="truncate">{t.title || "Untitled thread"}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}

          {documents.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Documents">
                {documents.slice(0, 50).map((d) => (
                  <CommandItem
                    key={d.id}
                    value={`document ${d.name} ${d.id}`}
                    onSelect={() => run(() => setOpenDoc({ documentId: d.id, filename: d.name }))}
                  >
                    <FileText className="mr-2 h-4 w-4 text-muted-foreground" />
                    <span className="truncate">{d.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
        </CommandList>
      </CommandDialog>

      <DocReader doc={openDoc} onClose={() => setOpenDoc(null)} />
    </>
  );
}
