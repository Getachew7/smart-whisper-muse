import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";

import appCss from "../styles.css?url";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { UploadVault } from "@/components/UploadVault";
import { MindvaultProvider, useMindvault } from "@/context/MindvaultContext";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** Shows the active workspace in the top header (real context, not a placeholder). */
function WorkspaceBadge() {
  const { activeWorkspace } = useMindvault();
  return (
    <span className="flex items-center gap-1.5 min-w-0 text-xs">
      <span className="text-sm leading-none">{activeWorkspace.emoji}</span>
      <span className="font-medium truncate text-foreground/90">{activeWorkspace.name}</span>
    </span>
  );
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-gradient">404</h1>
        <h2 className="mt-4 text-xl font-semibold">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          That route doesn't live in this vault.
        </p>
        <div className="mt-6">
          <Link to="/" className="inline-flex items-center justify-center rounded-md bg-gradient-violet px-4 py-2 text-sm font-medium text-primary-foreground shadow-glow">
            Back to Chat
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold">This page didn't load</h1>
        <p className="mt-2 text-sm text-muted-foreground">Something went sideways. Try again or head home.</p>
        <div className="mt-6 flex justify-center gap-2">
          <button
            onClick={() => { router.invalidate(); reset(); }}
            className="rounded-md bg-gradient-violet px-4 py-2 text-sm font-medium text-primary-foreground shadow-glow"
          >Try again</button>
          <a href="/" className="rounded-md border border-border px-4 py-2 text-sm">Go home</a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "MINDVAULT — Private Knowledge OS" },
      { name: "description", content: "A premium local-first AI knowledge dashboard. Chat with your private documents, transcripts, and notes." },
      { property: "og:title", content: "MINDVAULT — Private Knowledge OS" },
      { property: "og:description", content: "A premium local-first AI knowledge dashboard. Chat with your private documents, transcripts, and notes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "MINDVAULT — Private Knowledge OS" },
      { name: "twitter:description", content: "A premium local-first AI knowledge dashboard. Chat with your private documents, transcripts, and notes." },
      { property: "og:image", content: "https://storage.googleapis.com/gpt-engineer-file-uploads/attachments/og-images/0734f19f-5869-4b6e-9e1d-8cd1f894f940" },
      { name: "twitter:image", content: "https://storage.googleapis.com/gpt-engineer-file-uploads/attachments/og-images/0734f19f-5869-4b6e-9e1d-8cd1f894f940" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head><HeadContent /></head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const [railCollapsed, setRailCollapsed] = useState(true); // default collapsed
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={150}>
        <MindvaultProvider>
          <SidebarProvider>
            <div className="h-screen overflow-hidden flex w-full bg-background">
              <AppSidebar />

              <div className="flex-1 flex flex-col min-w-0 h-screen">
                <header className="h-12 shrink-0 flex items-center justify-between border-b border-border/70 px-3 glass z-20">
                  <div className="flex items-center gap-2 min-w-0">
                    <SidebarTrigger className="h-8 w-8" />
                    <WorkspaceBadge />
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Ollama · localhost:11434
                  </div>
                </header>

                <div className="flex-1 flex min-h-0">
                  <main className="flex-1 min-w-0 min-h-0 flex flex-col">
                    <Outlet />
                  </main>
                  <aside
                    className={cn(
                      "hidden lg:flex shrink-0 border-l border-border bg-sidebar/40 flex-col min-h-0 overflow-hidden transition-[width] duration-300 ease-out",
                      railCollapsed ? "w-[56px] p-2 overflow-y-hidden" : "w-[340px] p-4 overflow-y-auto",
                    )}
                  >
                    <UploadVault
                      collapsed={railCollapsed}
                      onToggle={() => setRailCollapsed((v) => !v)}
                    />
                  </aside>
                </div>
              </div>
            </div>
          </SidebarProvider>
        </MindvaultProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
