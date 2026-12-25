import React, { createContext, useContext, useMemo } from "react";
import { CITATION } from "@/lib/cite-numbers";

/**
 * A small, dependency-free Markdown renderer tuned for the kind of output
 * Gemma/LLMs emit: headings, bold, italic, inline code, fenced code blocks,
 * bullet lists, numbered lists, blockquotes, and paragraphs. Not a full
 * CommonMark implementation — just the constructs that actually show up in
 * chat answers, styled like Claude/ChatGPT.
 */

/* ---- minimal LaTeX → unicode, for the `$\rightarrow$`-style math LLMs emit ---- */
const LATEX_SYMBOLS: Record<string, string> = {
  rightarrow: "→", longrightarrow: "→", to: "→", mapsto: "↦", Rightarrow: "⇒",
  leftarrow: "←", longleftarrow: "←", Leftarrow: "⇐",
  leftrightarrow: "↔", Leftrightarrow: "⇔", uparrow: "↑", downarrow: "↓",
  times: "×", div: "÷", cdot: "·", ast: "∗", pm: "±", mp: "∓",
  leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠",
  approx: "≈", equiv: "≡", sim: "∼", propto: "∝",
  infty: "∞", sum: "∑", prod: "∏", int: "∫", partial: "∂", nabla: "∇", sqrt: "√",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε",
  theta: "θ", lambda: "λ", mu: "μ", nu: "ν", pi: "π", rho: "ρ", sigma: "σ",
  tau: "τ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Delta: "Δ", Gamma: "Γ", Theta: "Θ", Lambda: "Λ", Sigma: "Σ", Phi: "Φ",
  Psi: "Ψ", Omega: "Ω", Pi: "Π",
  bullet: "•", star: "★", dots: "…", ldots: "…", cdots: "⋯",
  rightarrowfill: "→", Longrightarrow: "⇒",
};

function convertMath(inner: string): string {
  return inner
    .replace(/\\([a-zA-Z]+)/g, (_m, cmd: string) => LATEX_SYMBOLS[cmd] ?? cmd)
    .replace(/[{}\\$]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function delatex(text: string): string {
  if (text.indexOf("$") === -1 && text.indexOf("\\") === -1) return text;
  return (
    text
      // Inline math spans that contain an actual command (a backslash), so plain
      // prices like "$5" or "$1,000" are left untouched.
      .replace(/\$([^$]*\\[^$]*)\$/g, (_m, inner: string) => convertMath(inner))
      // Bare commands the model sometimes emits without $…$ delimiters.
      .replace(
        /\\(rightarrow|longrightarrow|to|leftarrow|leftrightarrow|Rightarrow|Leftarrow|uparrow|downarrow|times|div|cdot|leq|geq|neq|approx|equiv|pm|infty|ldots|cdots|dots)\b/g,
        (_m, cmd: string) => LATEX_SYMBOLS[cmd] ?? _m,
      )
  );
}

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
  const block = me.closest("li, p, tr, blockquote, h1, h2, h3, h4, h5, h6") ?? me;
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

/* ---- inline formatting: bold / italic / code, applied to a text string ---- */
function renderInline(text: string, keyBase: string): React.ReactNode[] {
  // Models write <br> inside table cells, where Markdown has no other line break.
  const parts = text.split(/\s*<br\s*\/?>\s*/i);
  if (parts.length > 1) {
    return parts.flatMap((part, j) => [
      ...(j > 0 ? [<br key={`${keyBase}-br${j}`} />] : []),
      ...renderInline(part, `${keyBase}-l${j}`),
    ]);
  }
  text = delatex(text);
  const nodes: React.ReactNode[] = [];
  // Tokenize on `code`, **bold**, *italic* / _italic_
 const regex = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|((?<!\w)_[^_\n]+_(?!\w))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) nodes.push(<CitedText key={`${keyBase}-t${i}`} text={text.slice(last, m.index)} />);
    const tok = m[0];
    const key = `${keyBase}-i${i++}`;
    if (tok.startsWith("`")) {
      nodes.push(
        <CodeText key={key} text={tok.slice(1, -1)} />,
      );
    } else if (tok.startsWith("**")) {
      nodes.push(<strong key={key} className="font-semibold text-foreground">{renderInline(tok.slice(2, -2), key)}</strong>);
    } else if (tok.startsWith("*")) {
      nodes.push(<em key={key}>{renderInline(tok.slice(1, -1), key)}</em>);
    } else if (tok.startsWith("_")) {
      nodes.push(<em key={key}>{renderInline(tok.slice(1, -1), key)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) nodes.push(<CitedText key={`${keyBase}-end`} text={text.slice(last)} />);
  return nodes;
}

type Block =
  | { type: "h"; level: number; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "code"; lang: string; lines: string[] }
  | { type: "quote"; lines: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "p"; text: string }
  | { type: "hr" };

/* Split a markdown table row "| a | b |" into trimmed cells. */
function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  // Split on | that isn't escaped as \|
  return s.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
}

/* Is this line a GFM table separator row, e.g. |---|:--:|---| ? */
function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{1,}:?$/.test(c.replace(/\s/g, "")));
}

/* ---- group raw lines into blocks ---- */
function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  const isBullet = (l: string) => /^\s*[-*•]\s+/.test(l);
  const isNumbered = (l: string) => /^\s*\d+[.)]\s+/.test(l);

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (/^\s*```/.test(line)) {
      const lang = line.replace(/^\s*```/, "").trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      blocks.push({ type: "code", lang, lines: codeLines });
      continue;
    }

    // Blank line
    if (line.trim() === "") { i++; continue; }

    // Horizontal rule
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) { blocks.push({ type: "hr" }); i++; continue; }

    // Heading
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) { blocks.push({ type: "h", level: h[1].length, text: h[2].trim() }); i++; continue; }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push({ type: "quote", lines: quote });
      continue;
    }

    // Bullet list
    if (isBullet(line)) {
      const items: string[] = [];
      while (i < lines.length && isBullet(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ""));
        i++;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    // Numbered list
    if (isNumbered(line)) {
      const items: string[] = [];
      while (i < lines.length && isNumbered(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ""));
        i++;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    // GFM table: a header row containing '|', immediately followed by a
    // separator row like |---|---|. Without the separator it's not a table.
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2; // consume header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
        if (/^\s*```/.test(lines[i])) break;
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Paragraph — gather consecutive non-blank, non-special lines
    const para: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^\s*```/.test(lines[i]) &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !isBullet(lines[i]) &&
      !isNumbered(lines[i]) &&
      !/^\s*>\s?/.test(lines[i])
    ) {
      para.push(lines[i]);
      i++;
    }
    blocks.push({ type: "p", text: para.join(" ") });
  }

  return blocks;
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
  const blocks = parseBlocks(content.replace(CITATION_MARK, " ($1)"));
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
      {blocks.map((b, idx) => {
        const key = `b${idx}`;
        switch (b.type) {
          case "h": {
            const Tag = (`h${Math.min(b.level, 6)}`) as keyof React.JSX.IntrinsicElements;
            return <Tag key={key} className={HEADING_CLASS[b.level] ?? HEADING_CLASS[3]}>{renderInline(b.text, key)}</Tag>;
          }
          case "ul":
            return (
              <ul key={key} className="list-disc pl-6 mb-4 last:mb-0 space-y-2 marker:text-muted-foreground">
                {b.items.map((it, j) => <li key={`${key}-${j}`} className="pl-1.5 leading-[1.7]">{renderInline(it, `${key}-${j}`)}</li>)}
              </ul>
            );
          case "ol":
            return (
              <ol key={key} className="list-decimal pl-6 mb-4 last:mb-0 space-y-2 marker:text-muted-foreground marker:font-medium">
                {b.items.map((it, j) => <li key={`${key}-${j}`} className="pl-1.5 leading-[1.7]">{renderInline(it, `${key}-${j}`)}</li>)}
              </ol>
            );
          case "table":
            return (
              <div key={key} className="mb-4 last:mb-0 overflow-x-auto rounded-lg border border-border">
                <table className="w-full border-collapse text-[14px]">
                  <thead>
                    <tr className="border-b border-border bg-muted/40">
                      {b.headers.map((h, j) => (
                        <th key={`${key}-h${j}`} className="px-3.5 py-2.5 text-left font-semibold text-foreground whitespace-nowrap">
                          {renderInline(h, `${key}-h${j}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, ri) => (
                      <tr key={`${key}-r${ri}`} className="border-b border-border/50 last:border-0 even:bg-muted/15">
                        {row.map((cell, ci) => (
                          <td key={`${key}-r${ri}c${ci}`} className="px-3.5 py-2.5 align-top text-foreground/90">
                            {renderInline(cell, `${key}-r${ri}c${ci}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "code":
            return (
              <pre key={key} className="mb-4 last:mb-0 rounded-xl bg-muted border border-border/70 p-4 overflow-x-auto text-[13px] font-mono leading-[1.6] text-foreground/90">
                <code>{b.lines.join("\n")}</code>
              </pre>
            );
          case "quote":
            return (
              <blockquote key={key} className="mb-4 last:mb-0 border-l-[3px] border-primary/40 pl-4 py-1 text-muted-foreground italic space-y-1.5">
                {b.lines.map((l, j) => <p key={`${key}-${j}`}>{renderInline(l, `${key}-${j}`)}</p>)}
              </blockquote>
            );
          case "hr":
            return <hr key={key} className="my-6 border-border/60" />;
          case "p":
          default:
            return <p key={key} className="mb-4 last:mb-0">{renderInline((b as { text: string }).text, key)}</p>;
        }
      })}
    </div>
    </CiteContext.Provider>
  );
}
