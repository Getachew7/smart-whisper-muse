import { useEffect, useRef, useState, KeyboardEvent } from "react";
import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import {
  MessageSquare,
  Database,
  FolderUp,
  BarChart3,
  Settings,
  ScrollText,
  History,
  ChevronsUpDown,
  Check,
  Sparkles,
  Plus,
  MoreHorizontal,
  Pencil,
  Trash2,
  Search,
  Star,
  LogOut,
  KeyRound,
  Users,
  X,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { cn } from "@/lib/utils";
import { useMindvault, isBroken, Thread } from "@/context/MindvaultContext";
import { useAccount } from "@/components/AccountGate";
import { useNewProblems } from "@/components/RecentProblems";
import { PasswordForm } from "@/components/PasswordForm";
import { ShareWorkspace } from "@/components/ShareWorkspace";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Who is signed in, with a menu to change the password or sign out. */
function AccountMenu({ compact = false }: { compact?: boolean }) {
  const { user, signOut } = useAccount();
  const [changing, setChanging] = useState(false);
  const words = user.name.trim().split(/\s+/);
  const initials = (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Account: ${user.name}`}
          className={cn(
            "flex items-center gap-2.5 rounded-lg text-left",
            compact ? "mx-auto" : "-m-1 w-[calc(100%+0.5rem)] p-1 transition hover:bg-sidebar-accent",
          )}
        >
          <span className="h-8 w-8 shrink-0 rounded-full bg-surface-hover border border-border flex items-center justify-center text-xs font-semibold text-foreground">
            {initials}
          </span>
          {!compact && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium truncate">{user.name}</span>
                <span className="block text-[11px] text-muted-foreground truncate">{user.email}</span>
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-56">
        <DropdownMenuItem className="gap-2" onClick={() => setChanging(true)}>
          <KeyRound className="h-3.5 w-3.5" /> Change password
        </DropdownMenuItem>
        <DropdownMenuItem
          className="gap-2"
          onClick={() => signOut().catch((e) => toast.error(`Could not sign out: ${(e as Error).message}`))}
        >
          <LogOut className="h-3.5 w-3.5" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={changing} onOpenChange={setChanging}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>This signs you out in every other browser.</DialogDescription>
        </DialogHeader>
        <PasswordForm onDone={() => { setChanging(false); toast.success("Your password is changed."); }} />
      </DialogContent>
    </Dialog>
    </>
  );
}

const navItems: { title: string; url: string; icon: typeof Users; adminOnly?: boolean }[] = [
  { title: "Chat", url: "/", icon: MessageSquare },
  { title: "Knowledge Base", url: "/knowledge", icon: Database },
  { title: "Ledger", url: "/ledger", icon: ScrollText },
  { title: "Timeline", url: "/timeline", icon: History },
  { title: "Documents Vault", url: "/vault", icon: FolderUp },
  { title: "Analytics", url: "/analytics", icon: BarChart3 },
  { title: "People", url: "/people", icon: Users, adminOnly: true },
  { title: "Settings", url: "/settings", icon: Settings, adminOnly: true },
];

// ---------------------------------------------------------------------------
// Thread row — inline rename, three-dot menu, active state
// ---------------------------------------------------------------------------

interface ThreadRowProps {
  thread: Thread;
  isActive: boolean;
  isOnChatRoute: boolean;
  onSelect: () => void;
  onRequestRename: () => void;
  onRequestDelete: () => void;
  onToggleStar: () => void;
  renaming: boolean;
  onCommitRename: (next: string) => void;
  onCancelRename: () => void;
}

function ThreadRow({
  thread,
  isActive,
  isOnChatRoute,
  onSelect,
  onRequestRename,
  onRequestDelete,
  onToggleStar,
  renaming,
  onCommitRename,
  onCancelRename,
}: ThreadRowProps) {
  const [draft, setDraft] = useState(thread.title);
  const inputRef = useRef<HTMLInputElement>(null);

  // Reset the draft whenever rename mode is (re)entered so the input always
  // reflects the current title rather than a stale buffer.
  useEffect(() => {
    if (renaming) {
      setDraft(thread.title);
      // Defer focus so the input is mounted; selectAll for fast retyping.
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [renaming, thread.title]);

  const commit = () => onCommitRename(draft);
  const cancel = () => {
    setDraft(thread.title);
    onCancelRename();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  };

  // The active state only "wins" when the user is on the chat route. On
  // /knowledge or /vault the thread can still be the *selected context*
  // but the chat isn't what's on screen, so a softer pill reads better.
  const showActiveGlow = isActive && isOnChatRoute;

  return (
    <SidebarMenuItem>
      <div
        className={cn(
          "group relative flex items-center rounded-md transition-colors",
          showActiveGlow
            ? "bg-sidebar-accent"
            : isActive
              ? "bg-sidebar-accent/60"
              : "hover:bg-sidebar-accent/50",
        )}
      >
        {showActiveGlow && (
          <motion.span
            layoutId="sidebar-thread-active"
            className="absolute inset-0 rounded-md bg-foreground/[0.07] pointer-events-none"
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
          />
        )}

        {renaming ? (
          <div className="flex-1 px-2 py-1.5 relative z-10">
            <input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKey}
              onBlur={commit}
              className="w-full bg-transparent text-sm outline-none border-b border-primary/60 pb-0.5"
              maxLength={80}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={onSelect}
            onDoubleClick={onRequestRename}
            className="flex-1 min-w-0 text-left px-2 py-1.5 relative z-10"
            title={thread.title}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              {thread.starred && (
                <Star className="h-3 w-3 shrink-0 fill-current text-amber-500" />
              )}
              <span className="block truncate text-sm">{thread.title}</span>
            </span>
          </button>
        )}

        {!renaming && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`Options for ${thread.title}`}
                onClick={(e) => e.stopPropagation()}
                className={cn(
                  "relative z-10 mr-1 h-7 w-7 inline-flex items-center justify-center rounded-md",
                  "text-muted-foreground hover:text-foreground hover:bg-sidebar-border/60",
                  "opacity-0 group-hover:opacity-100 data-[state=open]:opacity-100",
                  "focus:opacity-100 focus:outline-none transition-opacity",
                  isActive && "opacity-100",
                )}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={onToggleStar} className="gap-2 text-sm">
                <Star className={cn("h-3.5 w-3.5", thread.starred && "fill-current text-amber-500")} />
                {thread.starred ? "Unstar Thread" : "Star Thread"}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onRequestRename} className="gap-2 text-sm">
                <Pencil className="h-3.5 w-3.5" />
                Rename Thread
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={onRequestDelete}
                className="gap-2 text-sm text-destructive focus:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Thread
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </SidebarMenuItem>
  );
}

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();

  const {
    workspaces,
    activeWorkspace,
    setActiveWorkspace,
    createWorkspace,
    deleteWorkspace,
    toggleWorkspaceStar,
    workspaceThreads,
    activeThreadId,
    setActiveThread,
    createThread,
    renameThread,
    deleteThread,
    toggleThreadStar,
    storageUsedMb,
    storageQuotaMb,
    documents,
  } = useMindvault();

  // Workspace create/delete dialog state
  const [showNewWorkspace, setShowNewWorkspace] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [workspacePendingDelete, setWorkspacePendingDelete] = useState<string | null>(null);

  const { user } = useAccount();
  const [sharing, setSharing] = useState(false);
  const visibleNav = navItems.filter((item) => !item.adminOnly || user.role === "admin");

  const pct = Math.min(100, (storageUsedMb / storageQuotaMb) * 100);
  const isOnChatRoute = pathname === "/";
  const brokenFiles = documents.filter(isBroken).length;
  const newProblems = useNewProblems(user.role === "admin");
  // What needs attention, by page: a small red number next to its name.
  const badges: Record<string, { count: number; title: string }> = {
    "/vault": { count: brokenFiles, title: `Answers can't use ${brokenFiles} file${brokenFiles === 1 ? "" : "s"} here` },
    "/settings": { count: newProblems, title: `${newProblems} new problem${newProblems === 1 ? "" : "s"}. Open Settings to see what failed.` },
  };

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Thread | null>(null);
  const [threadQuery, setThreadQuery] = useState("");

  // Filter the loaded threads by title (case-insensitive). Purely client-side
  // over what's already in the sidebar — no fetch, no server round-trip.
  const normalizedThreadQuery = threadQuery.trim().toLowerCase();
  const matchedThreads = normalizedThreadQuery
    ? workspaceThreads.filter((t) => t.title.toLowerCase().includes(normalizedThreadQuery))
    : workspaceThreads;
  // Starred threads float to the top; recency order is preserved within each
  // group (Array.prototype.sort is stable in modern engines).
  const filteredThreads = [...matchedThreads].sort(
    (a, b) => Number(b.starred) - Number(a.starred),
  );

  const onSelectThread = (id: string) => {
    setActiveThread(id);
    // Selecting a thread always means "I want to see this conversation," so
    // we route to the chat view if the user is somewhere else.
    if (!isOnChatRoute) void navigate({ to: "/" });
  };

  const onNewThread = () => {
    createThread();
    if (!isOnChatRoute) void navigate({ to: "/" });
  };

  const onCommitRename = (id: string, next: string) => {
    renameThread(id, next);
    setRenamingId(null);
  };

  const confirmDelete = () => {
    if (pendingDelete) {
      deleteThread(pendingDelete.id);
      setPendingDelete(null);
    }
  };

  return (
    <Sidebar collapsible="icon" className="border-r border-sidebar-border">
      <SidebarHeader className="p-3">
        <div className="flex items-center gap-2 px-1 py-1">
          <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center">
            <Sparkles className="h-4 w-4 text-primary-foreground" />
          </div>
          {!collapsed && (
            <div className="flex flex-col leading-tight">
              <span className="text-sm font-semibold tracking-tight">MINDVAULT</span>
              <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">private knowledge OS</span>
            </div>
          )}
        </div>

        {!collapsed && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="mt-3 w-full flex items-center justify-between gap-2 rounded-lg border border-sidebar-border bg-sidebar-accent/40 hover:bg-sidebar-accent transition px-3 py-2 text-left">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="truncate text-sm font-medium">{activeWorkspace.name}</span>
                </span>
                <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              {[...workspaces]
                .sort((a, b) => Number(b.starred) - Number(a.starred))
                .map((w) => (
                <DropdownMenuItem key={w.id} onClick={() => setActiveWorkspace(w)} className="gap-2">
                  <span className="flex-1 truncate">{w.name}</span>
                  {w.id === activeWorkspace.id && <Check className="h-3.5 w-3.5 shrink-0" />}
                  <button
                    type="button"
                    aria-label={w.starred ? `Unstar ${w.name}` : `Star ${w.name}`}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleWorkspaceStar(w.id); }}
                    className="-mr-1 h-6 w-6 inline-flex items-center justify-center rounded text-muted-foreground hover:text-amber-500 hover:bg-sidebar-border/60 transition-colors"
                  >
                    <Star className={cn("h-3.5 w-3.5", w.starred && "fill-current text-amber-500")} />
                  </button>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => { setNewWorkspaceName(""); setShowNewWorkspace(true); }}
                className="gap-2 text-sm"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New workspace</span>
              </DropdownMenuItem>
              {activeWorkspace.myRole === "owner" && (
                <DropdownMenuItem onClick={() => setSharing(true)} className="gap-2 text-sm">
                  <Users className="h-3.5 w-3.5" />
                  <span className="truncate">People in “{activeWorkspace.name}”</span>
                </DropdownMenuItem>
              )}
              {workspaces.length > 1 && activeWorkspace.myRole === "owner" && (
                <DropdownMenuItem
                  onClick={() => setWorkspacePendingDelete(activeWorkspace.id)}
                  className="gap-2 text-sm text-destructive focus:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete “{activeWorkspace.name}”</span>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </SidebarHeader>

      <SidebarContent className="px-2">
        {/* ------------------------------ Navigate ------------------------------ */}
        <SidebarGroup>
          {!collapsed && <SidebarGroupLabel className="text-[10px] uppercase tracking-[0.18em]">Navigate</SidebarGroupLabel>}
          <SidebarGroupContent>
            <SidebarMenu>
              {visibleNav.map((item) => {
                const active = pathname === item.url;
                const badge = badges[item.url];
                return (
                  <SidebarMenuItem key={item.url}>
                    <SidebarMenuButton asChild isActive={active} className="relative h-9">
                      <Link to={item.url} className="flex items-center gap-3">
                        {active && (
                          <motion.span
                            layoutId="sidebar-active"
                            className="absolute inset-0 rounded-md bg-foreground/[0.07]"
                            transition={{ type: "spring", stiffness: 380, damping: 32 }}
                          />
                        )}
                        <item.icon className="h-4 w-4 relative z-10" />
                        {!collapsed && <span className="relative z-10 text-sm">{item.title}</span>}
                        {!!badge?.count && (
                          <span
                            title={badge.title}
                            aria-label={badge.title}
                            className={cn(
                              "z-10 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium tabular-nums text-destructive-foreground",
                              collapsed ? "absolute right-0 top-0" : "relative ml-auto",
                            )}
                          >
                            {badge.count > 99 ? "99+" : badge.count}
                          </span>
                        )}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* ------------------------------ Chat Spaces ------------------------------ */}
        {!collapsed && (
          <SidebarGroup>
            <div className="flex items-center justify-between pr-1">
              <SidebarGroupLabel className="text-[10px] uppercase tracking-[0.18em]">
                Chat Spaces
              </SidebarGroupLabel>
            </div>

            <SidebarGroupContent>
              <button
                type="button"
                onClick={onNewThread}
                className={cn(
                  "group mb-1.5 w-full flex items-center gap-2 rounded-md border border-dashed border-sidebar-border",
                  "bg-sidebar-accent/30 hover:bg-sidebar-accent hover:border-primary/50",
                  "px-2.5 py-1.5 text-left text-sm transition-colors",
                )}
              >
                <span className="h-5 w-5 rounded-md bg-surface-hover border border-border flex items-center justify-center shrink-0">
                  <Plus className="h-3 w-3 text-primary-foreground" />
                </span>
                <span className="flex-1 truncate text-sm">New Thread</span>
              </button>

              {workspaceThreads.length > 0 && (
                <div className="relative mb-1.5">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={threadQuery}
                    onChange={(e) => setThreadQuery(e.target.value)}
                    placeholder="Search threads"
                    aria-label="Search threads"
                    className="w-full rounded-md border border-sidebar-border bg-sidebar-accent/30 py-1.5 pl-8 pr-7 text-sm text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/40"
                  />
                  {threadQuery && (
                    <button
                      type="button"
                      onClick={() => setThreadQuery("")}
                      aria-label="Clear search"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:text-sidebar-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}

              <div className="h-px bg-sidebar-border/60 mx-1 my-2" />

              <SidebarMenu>
                {workspaceThreads.length === 0 ? (
                  <div className="px-2.5 py-2 text-[11px] text-muted-foreground">
                    No threads yet. Start a new one above.
                  </div>
                ) : filteredThreads.length === 0 ? (
                  <div className="px-2.5 py-2 text-[11px] text-muted-foreground">
                    No threads match “{threadQuery.trim()}”.
                  </div>
                ) : (
                  <AnimatePresence initial={false}>
                    {filteredThreads.map((t) => (
                      <motion.div
                        key={t.id}
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.15 }}
                      >
                        <ThreadRow
                          thread={t}
                          isActive={t.id === activeThreadId}
                          isOnChatRoute={isOnChatRoute}
                          renaming={renamingId === t.id}
                          onSelect={() => onSelectThread(t.id)}
                          onRequestRename={() => setRenamingId(t.id)}
                          onRequestDelete={() => setPendingDelete(t)}
                          onToggleStar={() => toggleThreadStar(t.id)}
                          onCommitRename={(next) => onCommitRename(t.id, next)}
                          onCancelRename={() => setRenamingId(null)}
                        />
                      </motion.div>
                    ))}
                  </AnimatePresence>
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>

      <SidebarFooter className="p-3">
        {!collapsed ? (
          <div className="rounded-xl border border-sidebar-border bg-sidebar-accent/40 p-3">
            <AccountMenu />
            <div className="mt-3">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1.5">
                <span>Storage</span>
                <span className="tabular-nums">{storageUsedMb.toFixed(1)} / {storageQuotaMb} MB</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-sidebar-border overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.8, ease: "easeOut" }}
                  className="h-full bg-muted-foreground/50"
                />
              </div>
            </div>
          </div>
        ) : (
          <AccountMenu compact />
        )}
      </SidebarFooter>

      {/* Delete confirmation — destructive, so we don't fire instantly */}
      <AlertDialog open={pendingDelete !== null} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this thread?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{pendingDelete?.title}</span> and all of its
              messages will be removed. Any documents you ingested into this thread will also be purged from
              the vector store. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete Thread
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ShareWorkspace workspace={sharing ? activeWorkspace : null} onClose={() => setSharing(false)} />

      {/* New workspace */}
      <AlertDialog open={showNewWorkspace} onOpenChange={setShowNewWorkspace}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>New workspace</AlertDialogTitle>
            <AlertDialogDescription>
              A workspace keeps its own documents and conversations, separate from the others.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <input
            autoFocus
            value={newWorkspaceName}
            onChange={(e) => setNewWorkspaceName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && newWorkspaceName.trim()) {
                createWorkspace(newWorkspaceName);
                setShowNewWorkspace(false);
              }
            }}
            placeholder="e.g. Work Notes, Research, Personal"
            className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary/50"
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                createWorkspace(newWorkspaceName);
                setShowNewWorkspace(false);
              }}
              disabled={!newWorkspaceName.trim()}
            >
              Create
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete workspace */}
      <AlertDialog
        open={workspacePendingDelete !== null}
        onOpenChange={(open) => !open && setWorkspacePendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this workspace?</AlertDialogTitle>
            <AlertDialogDescription>
              All of this workspace's conversations and documents — including their embedded chunks in the
              vector store — will be permanently removed, for everyone who belongs to it. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (workspacePendingDelete) deleteWorkspace(workspacePendingDelete);
                setWorkspacePendingDelete(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete Workspace
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Sidebar>
  );
}
