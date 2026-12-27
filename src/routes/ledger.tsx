import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, ReactNode } from "react";
import { ScrollText, FileText, Check, Search, X } from "lucide-react";
import { useMindvault } from "@/context/MindvaultContext";
import * as api from "@/lib/api/mindvault";
import type { LedgerData, LedgerItem, LedgerAction } from "@/lib/api/mindvault";
import { DocReader, OpenDoc } from "@/components/DocReader";
import { cn } from "@/lib/utils";
import { useBackAgain } from "@/lib/connection";

export const Route = createFileRoute("/ledger")({
  head: () => ({
    meta: [
      { title: "Ledger — MINDVAULT" },
      {
        name: "description",
        content:
          "Every decision, action item, and fact from your documents, traced to its source.",
      },
      { property: "og:title", content: "Ledger — MINDVAULT" },
    ],
  }),
  component: LedgerPage,
});

type Tab = "decisions" | "actions" | "facts";

// A grounded source pill, styled with the `source` token. Click to open the full
// meeting in the reader, scrolled to the cited text where possible.
function SourceChip({ filename, onOpen }: { filename: string; onOpen?: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`Open ${filename}`}
      className="inline-flex max-w-[16rem] items-center gap-1 rounded-md bg-source px-1.5 py-0.5 text-[11px] text-source-foreground transition-colors hover:bg-source-foreground/15"
    >
      <FileText className="h-3 w-3 shrink-0" />
      <span className="truncate">{filename}</span>
    </button>
  );
}

function ItemRow({
  item,
  done,
  onOpenSource,
  children,
}: {
  item: LedgerItem;
  done?: boolean;
  onOpenSource?: () => void;
  children?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 border-b border-border/50 px-4 py-3 last:border-b-0">
      {children}
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "text-sm leading-relaxed",
            done ? "text-muted-foreground line-through" : "text-foreground",
          )}
        >
          {item.text}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <span className="tabular-nums">{item.date || "undated"}</span>
          <span className="text-muted-foreground/50">·</span>
          <SourceChip filename={item.source.filename} onOpen={onOpenSource} />
        </div>
      </div>
    </li>
  );
}

function LedgerPage() {
  const { activeWorkspace } = useMindvault();
  const [data, setData] = useState<LedgerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("decisions");
  const [query, setQuery] = useState("");
  const [doneKeys, setDoneKeys] = useState<Set<string>>(new Set());
  const [openDoc, setOpenDoc] = useState<OpenDoc | null>(null);

  const openSource = (item: LedgerItem) =>
    setOpenDoc({
      documentId: item.source.documentId,
      filename: item.source.filename,
      targets: item.text ? [item.text] : [],
      about: item.text ? [item.text] : [],
      query: query.trim() || undefined,
    });

  const back = useBackAgain();
  useEffect(() => {
    if (!activeWorkspace.id) return; // wait for the workspace to resolve (avoids //ledger 404)
    let cancelled = false;
    setLoading(true);
    setErr(null);
    setQuery("");
    api
      .getLedger(activeWorkspace.id)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setDoneKeys(new Set(d.actions.filter((a) => a.done).map((a) => a.key)));
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setErr(e?.message ?? String(e));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace.id, back]);

  const q = query.trim().toLowerCase();
  const match = (i: LedgerItem) =>
    !q || `${i.text} ${i.date} ${i.source.filename}`.toLowerCase().includes(q);

  const decisions = useMemo(() => (data?.decisions ?? []).filter(match), [data, q]);
  const actions = useMemo(() => (data?.actions ?? []).filter(match), [data, q]);
  const facts = useMemo(() => (data?.facts ?? []).filter(match), [data, q]);

  const toggleDone = (key: string) => {
    const markDone = !doneKeys.has(key);
    // optimistic
    setDoneKeys((prev) => {
      const next = new Set(prev);
      if (markDone) next.add(key);
      else next.delete(key);
      return next;
    });
    api.setActionState(activeWorkspace.id, key, markDone).catch(() => {
      // revert if the server rejected it
      setDoneKeys((prev) => {
        const next = new Set(prev);
        if (markDone) next.delete(key);
        else next.add(key);
        return next;
      });
    });
  };

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "decisions", label: "Decisions", count: data?.decisions.length ?? 0 },
    { id: "actions", label: "Action Items", count: data?.actions.length ?? 0 },
    { id: "facts", label: "Key Facts", count: data?.facts.length ?? 0 },
  ];

  const visible = tab === "decisions" ? decisions : tab === "actions" ? actions : facts;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-8 py-10">
        <h1 className="flex items-center gap-2.5 font-serif text-3xl font-medium tracking-tight">
          <ScrollText className="h-7 w-7 text-primary" />
          Ledger
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Every decision, action item, and fact from your documents — each traced to its source.
          {data ? ` Drawn from ${data.meetings} document${data.meetings === 1 ? "" : "s"}.` : ""}
        </p>
        {data && data.people.length > 0 && (
          <p className="mt-1 text-[12px] text-muted-foreground">People: {data.people.join(", ")}</p>
        )}

        {loading && <div className="mt-10 text-sm text-muted-foreground">Gathering the record…</div>}

        {err && !loading && (
          <div className="mt-10 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            Couldn't load the ledger: {err}
          </div>
        )}

        {data && !loading && (
          <>
            <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-sm transition-colors",
                      tab === t.id
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t.label}
                    <span className="ml-1.5 tabular-nums text-[11px] text-muted-foreground">
                      {t.count}
                    </span>
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search the ledger"
                  aria-label="Search the ledger"
                  className="w-56 rounded-md border border-border bg-surface py-1.5 pl-8 pr-7 text-sm outline-none focus:ring-1 focus:ring-primary/40"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 overflow-hidden rounded-2xl border border-border bg-card">
              {visible.length === 0 ? (
                <div className="px-4 py-10 text-center text-sm text-muted-foreground">
                  {q ? `Nothing matches “${query.trim()}”.` : "Nothing here yet."}
                </div>
              ) : (
                <ul>
                  {tab === "actions"
                    ? (visible as LedgerAction[]).map((a) => {
                        const isDone = doneKeys.has(a.key);
                        return (
                          <ItemRow
                            key={a.key}
                            item={a}
                            done={isDone}
                            onOpenSource={() => openSource(a)}
                          >
                            <button
                              type="button"
                              onClick={() => toggleDone(a.key)}
                              aria-label={isDone ? "Mark not done" : "Mark done"}
                              className={cn(
                                "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                                isDone
                                  ? "border-source-foreground/40 bg-source text-source-foreground"
                                  : "border-border hover:border-source-foreground/50",
                              )}
                            >
                              {isDone && <Check className="h-3 w-3" />}
                            </button>
                          </ItemRow>
                        );
                      })
                    : visible.map((i, idx) => (
                        <ItemRow key={idx} item={i} onOpenSource={() => openSource(i)} />
                      ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>

      <DocReader doc={openDoc} onClose={() => setOpenDoc(null)} />
    </div>
  );
}
