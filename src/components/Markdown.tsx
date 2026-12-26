import React, { createContext, useContext, useMemo } from "react";
import { CITATION } from "@/lib/cite-numbers";
import { parseBlocks, parseInline, type Block, type Inline } from "@/lib/markdown";

/** Shows an answer. What counts as formatting is decided in lib/markdown.ts. */

/* ---- file names in an answer: click to open the file at what it is cited for ---- */
export interface Cites {
  /** Names of the files that can be opened. */
  names: string[];
  /** The files behind the numbers in the text (see cite-numbers): number 1 is numbered[0]. */
  numbered: string[];
  /** `before` and `after` are the text around the name, which say what it is cited for. */
  open: (name: string, before: string, after: string) => void;
}
type Here = Cites & { find: RegExp | null };
const CiteContext = createContext<Here | null>(null);

/** What the block around `me` says before and after it, without the numbers of other citations. */
function around(me: HTMLElement): [string, string] {
  const block = me.closest("[data-said], p, tr, blockquote, h1, h2, h3, h4, h5, h6") ?? me;
  const range = document.createRange();
  const read = () => {
    const part = range.cloneContents();
    part.querySelectorAll("[data-cite]").forEach((x) => x.remove());
    // Table cells have no space between them.
    part.querySelectorAll("td, th").forEach((x) => x.append(" "));
    return part.textContent ?? "";
  };
  range.selectNodeContents(block);
  range.setEndBefore(me);
  const before = read();
  range.selectNodeContents(block);
  range.setStartAfter(me);
  return [before, read()];
}

/** One cited file, as a number or by name. Opens at what it is cited for. */
function CiteButton({ name, number }: { name: string; number?: number }) {
  const cites = useContext(CiteContext);
  return (
    <button
      type="button"
      data-cite={number}
      onClick={(e) => cites?.open(name, ...around(e.currentTarget))}
      title={number ? `${name}: open at this point` : `Open ${name} at this point`}
      aria-label={number ? `Source ${number}: ${name}` : undefined}
      className={
        number
          ? "relative -top-[0.3em] ml-[3px] inline-flex h-[17px] min-w-[17px] cursor-pointer items-center justify-center rounded-[5px] bg-source px-1 text-[10.5px] font-medium leading-none tabular-nums text-source-foreground transition-colors hover:bg-source-foreground hover:text-background"
          : "cursor-pointer break-all rounded-[3px] bg-source/50 px-1 text-left text-[0.88em] text-source-foreground underline decoration-dotted decoration-source-foreground/50 underline-offset-[3px] transition-colors hover:bg-source hover:decoration-solid"
      }
    >
      {number ?? name}
    </button>
  );
}

/** Plain text, with the file names in it made clickable. */
function CitedText({ text }: { text: string }) {
  const cites = useContext(CiteContext);
  if (!cites) return <>{text}</>;
  return (
    <>
      {text.split(CITATION).map((part, i) =>
        i % 2 ? (
          <React.Fragment key={i}>
            {part.split(",").map((n) => (
              <CiteButton key={n} name={cites.numbered[Number(n) - 1] ?? ""} number={Number(n)} />
            ))}
          </React.Fragment>
        ) : cites.find ? (
          <React.Fragment key={i}>
            {part.split(cites.find).map((p, k) => (k % 2 ? <CiteButton key={k} name={p} /> : p))}
          </React.Fragment>
        ) : (
          part
        ),
      )}
    </>
  );
}

/* A file name in `code` marks becomes a plain clickable name. */
function CodeText({ text }: { text: string }) {
  const find = useContext(CiteContext)?.find;
  if (find && text.trim().split(find).filter(Boolean).length === 1 && find.test(text)) return <CitedText text={text.trim()} />;
  return (
    <code className="rounded bg-muted/60 px-1.5 py-0.5 text-[0.85em] font-mono text-foreground/90">
      {text}
    </code>
  );
}

const inline = (text: string) => <Nodes nodes={parseInline(text)} />;

function Nodes({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) =>
        n.type === "text" ? (
          <CitedText key={i} text={n.text} />
        ) : n.type === "code" ? (
          <CodeText key={i} text={n.text} />
        ) : n.type === "br" ? (
          <br key={i} />
        ) : n.type === "strong" ? (
          <strong key={i} className="font-semibold text-foreground"><Nodes nodes={n.children} /></strong>
        ) : (
          <em key={i}><Nodes nodes={n.children} /></em>
        ),
      )}
    </>
  );
}

const HEADING_CLASS: Record<number, string> = {
  1: "text-[1.45rem] font-serif font-medium leading-snug mt-7 mb-3 tracking-tight text-foreground first:mt-0",
  2: "text-[1.2rem] font-serif font-medium leading-snug mt-7 mb-2.5 tracking-tight text-foreground first:mt-0",
  3: "text-[1.05rem] font-semibold leading-snug mt-6 mb-2 text-foreground first:mt-0",
  4: "text-[0.95rem] font-semibold mt-5 mb-1.5 text-foreground first:mt-0",
  5: "text-[0.9rem] font-semibold mt-5 mb-1.5 text-foreground first:mt-0",
  6: "text-[0.8rem] font-semibold mt-5 mb-1.5 uppercase tracking-[0.09em] text-muted-foreground first:mt-0",
};

// gpt-oss marks citations as 【file.docx】 or 【file.docx†L1-L9】; show them as (file.docx).
// Only when the mark holds a file name, so real 【…】 text in a document is left alone.
const CITATION_MARK = /\s*【([^】†]+\.[A-Za-z0-9]{2,5})(?:†[^】]*)?】/g;

export function Markdown({ content, cites }: { content: string; cites?: Cites }) {
  const blocks = useMemo(() => parseBlocks(content.replace(CITATION_MARK, " ($1)")), [content]);
  const here = useMemo<Here | null>(() => {
    if (!cites) return null;
    const said = content.toLowerCase();
    // Longest first, so that "Plan (1).docx" isn't read as "Plan".
    const names = [...new Set(cites.names)]
      .filter((n) => n.length > 3 && said.includes(n.toLowerCase()))
      .sort((a, b) => b.length - a.length)
      .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return { ...cites, find: names.length ? new RegExp(`(?<![\\w])(${names.join("|")})(?![\\w])`, "i") : null };
  }, [cites, content]);
  return (
    <CiteContext.Provider value={here}>
    <div className="break-words text-[15px] leading-[1.75] text-foreground">
      <Blocks blocks={blocks} />
    </div>
    </CiteContext.Provider>
  );
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return <>{blocks.map((b, i) => <BlockView key={i} b={b} />)}</>;
}

function BlockView({ b }: { b: Block }) {
  switch (b.type) {
    case "h": {
      const Tag = `h${b.level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      return <Tag className={HEADING_CLASS[b.level]}>{inline(b.text)}</Tag>;
    }
    case "ul":
    case "ol": {
      const Tag = b.type;
      return (
        <Tag className={`${b.type === "ul" ? "list-disc" : "list-decimal marker:font-medium"} mb-4 space-y-2 pl-6 last:mb-0 marker:text-muted-foreground`}>
          {b.items.map((item, i) => (
            <li key={i} value={item.number} className="pl-1.5 leading-[1.7]">
              <span data-said>{inline(item.text)}</span>
              {item.children.length > 0 && <div className="mt-2"><Blocks blocks={item.children} /></div>}
            </li>
          ))}
        </Tag>
      );
    }
    case "table":
      return (
        <div className="mb-4 last:mb-0 overflow-x-auto rounded-lg border border-border">
          <table className="w-full border-collapse text-[14px]">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                {b.headers.map((h, i) => (
                  <th key={i} className="px-3.5 py-2.5 text-left font-semibold text-foreground whitespace-nowrap">{inline(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, r) => (
                <tr key={r} className="border-b border-border/50 last:border-0 even:bg-muted/15">
                  {row.map((cell, i) => (
                    <td key={i} className="px-3.5 py-2.5 align-top text-foreground/90">{inline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "code":
      return (
        <pre className="mb-4 last:mb-0 rounded-xl bg-muted border border-border/70 p-4 overflow-x-auto text-[13px] font-mono leading-[1.6] text-foreground/90">
          <code>{b.text}</code>
        </pre>
      );
    case "quote":
      return (
        <blockquote className="mb-4 last:mb-0 border-l-[3px] border-primary/40 py-1 pl-4 italic text-muted-foreground">
          <Blocks blocks={b.children} />
        </blockquote>
      );
    case "hr":
      return <hr className="my-6 border-border/60" />;
    default:
      return <p className="mb-4 last:mb-0">{inline(b.text)}</p>;
  }
}
