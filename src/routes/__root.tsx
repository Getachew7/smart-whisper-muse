import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
import { MindvaultProvider } from "@/context/MindvaultContext";
import { TooltipProvider } from "@/components/ui/tooltip";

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
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={150}>
        <MindvaultProvider>
          <SidebarProvider>
            <div className="min-h-screen flex w-full bg-background">
              <AppSidebar />

              <div className="flex-1 flex flex-col min-w-0">
                <header className="h-12 flex items-center justify-between border-b border-border px-3 glass sticky top-0 z-20">
                  <div className="flex items-center gap-2">
                    <SidebarTrigger className="h-8 w-8" />
                    <span className="text-xs text-muted-foreground tracking-wide">workspace</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Ollama · localhost:11434
                  </div>
                </header>

                <div className="flex-1 flex min-h-0">
                  <main className="flex-1 min-w-0 relative">
                    <Outlet />
                  </main>
                  <aside className="hidden lg:flex w-[340px] border-l border-border bg-sidebar/40 flex-col p-4">
                    <UploadVault />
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
