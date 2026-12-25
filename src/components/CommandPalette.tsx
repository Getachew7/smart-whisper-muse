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
  Search,
  Users,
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
import { useAccount } from "@/components/AccountGate";

const ROUTES = [
  { label: "Chat", to: "/", icon: MessageSquare },
  { label: "Knowledge Base", to: "/knowledge", icon: Database },
  { label: "Ledger", to: "/ledger", icon: ScrollText },
  { label: "Timeline", to: "/timeline", icon: History },
  { label: "Documents Vault", to: "/vault", icon: FolderUp },
  { label: "Analytics", to: "/analytics", icon: BarChart3 },
  { label: "People", to: "/people", icon: Users, adminOnly: true },
  { label: "Settings", to: "/settings", icon: Settings, adminOnly: true },
] as const;

export function CommandPalette() {
  const navigate = useNavigate();
  const { user } = useAccount();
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

  // ⌘K / Ctrl+K toggles the palette anywhere in the app; a custom event opens it
  // (dispatched by the header trigger below).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("mv:open-command-palette", onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("mv:open-command-palette", onOpen);
    };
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
            {ROUTES.filter((r) => !("adminOnly" in r) || user.role === "admin").map((r) => (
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

// A small header affordance so the palette is discoverable without knowing the
// shortcut. Shows the right key label per platform and opens the palette on click.
export function CommandTrigger() {
  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad|iPod/.test(navigator.platform));
  }, []);
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("mv:open-command-palette"))}
      title="Search and jump"
      aria-label="Open command palette"
      className="hidden items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground sm:flex"
    >
      <Search className="h-3.5 w-3.5" />
      <span>Search</span>
      <kbd className="ml-0.5 rounded border border-border bg-background px-1 py-0.5 text-[10px] font-medium leading-none">
        {isMac ? "⌘K" : "Ctrl K"}
      </kbd>
    </button>
  );
}
