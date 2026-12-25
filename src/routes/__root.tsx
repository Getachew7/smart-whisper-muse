import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, useEffect } from "react";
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
import { CommandPalette, CommandTrigger } from "@/components/CommandPalette";
import { UploadVault } from "@/components/UploadVault";
import { AccountGate } from "@/components/AccountGate";
import { MindvaultProvider, useMindvault } from "@/context/MindvaultContext";
import * as api from "@/lib/api/mindvault";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import { Sun, Moon } from "lucide-react";

/** Shows the active workspace in the top header (real context, not a placeholder). */
function WorkspaceBadge() {
  const { activeWorkspace } = useMindvault();
  return (
    <span className="flex items-center gap-1.5 min-w-0 text-xs">
      <span className="font-medium truncate text-foreground/90">{activeWorkspace.name}</span>
    </span>
  );
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-primary">404</h1>
        <h2 className="mt-4 text-xl font-semibold">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          That route doesn't live in this vault.
        </p>
        <div className="mt-6">
          <Link to="/" className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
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
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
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
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Source+Serif+4:opsz,wght@8..60,400;8..60,500;8..60,600&display=swap" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

const themeInit = `try{var t=localStorage.getItem('mv-theme');if(t==='dark'){document.documentElement.classList.add('dark');}}catch(e){}`;

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function ThemeToggle() {
  const [isDark, setIsDark] = useState(false);
  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);
  const toggle = () => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("mv-theme", next ? "dark" : "light");
    } catch (e) {
      /* ignore */
    }
    setIsDark(next);
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Toggle light or dark theme"
      title="Toggle theme"
      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
    >
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}

function LlmStatus() {
  const [label, setLabel] = useState<{ provider: string; detail: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      api
        .getSettings()
        .then((s) => {
          if (!cancelled) setLabel(api.llmLabel(s));
        })
        .catch(() => {
          /* leave the pill hidden if settings can't be read */
        });
    };
    load();
    // Re-fetch when the provider is switched elsewhere (e.g. the composer
    // switcher) so the header stays in sync without a page refresh.
    const onChange = () => load();
    window.addEventListener("mindvault:settings-changed", onChange);
    return () => {
      cancelled = true;
      window.removeEventListener("mindvault:settings-changed", onChange);
    };
  }, []);
  if (!label) return null;
  return (
    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
      <span className="h-1.5 w-1.5 rounded-full bg-source-foreground animate-pulse" />
      {label.provider} · {label.detail}
    </div>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const [railCollapsed, setRailCollapsed] = useState(true); // default collapsed
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={150}>
        <AccountGate>
        <MindvaultProvider>
          <Toaster />
          <CommandPalette />
          <SidebarProvider>
            <div className="h-screen overflow-hidden flex w-full bg-background">
              <AppSidebar />

              <div className="flex-1 flex flex-col min-w-0 h-screen">
                <header className="h-12 shrink-0 flex items-center justify-between border-b border-border/70 px-3 glass z-20">
                  <div className="flex items-center gap-2 min-w-0">
                    <SidebarTrigger className="h-8 w-8" />
                    <WorkspaceBadge />
                  </div>
                  <div className="flex items-center gap-2">
                    <CommandTrigger />
                    <ThemeToggle />
                    <LlmStatus />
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
        </AccountGate>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
