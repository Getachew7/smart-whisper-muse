import React from "react";

/**
 * A small, dependency-free Markdown renderer tuned for the kind of output
 * Gemma/LLMs emit: headings, bold, italic, inline code, fenced code blocks,
 * bullet lists, numbered lists, blockquotes, and paragraphs. Not a full
 * CommonMark implementation — just the constructs that actually show up in
 * chat answers, styled like Claude/ChatGPT.
 */

/* ---- inline formatting: bold / italic / code, applied to a text string ---- */
function renderInline(text: string, keyBase: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Tokenize on `code`, **bold**, *italic* / _italic_
  const regex = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(_[^_]+_)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyBase}-i${i++}`;
    if (tok.startsWith("`")) {
      nodes.push(
        <code key={key} className="rounded bg-muted/60 px-1.5 py-0.5 text-[0.85em] font-mono text-foreground/90">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("**")) {
      nodes.push(<strong key={key} className="font-semibold text-foreground">{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("*")) {
      nodes.push(<em key={key}>{tok.slice(1, -1)}</em>);
    } else if (tok.startsWith("_")) {
      nodes.push(<em key={key}>{tok.slice(1, -1)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

type Block =
  | { type: "h"; level: number; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "code"; lang: string; lines: string[] }
  | { type: "quote"; lines: string[] }
  | { type: "p"; text: string }
  | { type: "hr" };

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
  1: "text-xl font-semibold mt-5 mb-2 text-foreground",
  2: "text-lg font-semibold mt-5 mb-2 text-foreground",
  3: "text-[15px] font-semibold mt-4 mb-1.5 text-foreground",
  4: "text-[14px] font-semibold mt-3 mb-1 text-foreground",
  5: "text-[13px] font-semibold mt-3 mb-1 text-foreground",
  6: "text-[13px] font-semibold mt-3 mb-1 text-muted-foreground",
};

export function Markdown({ content }: { content: string }) {
  const blocks = parseBlocks(content);
  return (
    <div className="text-[15px] leading-relaxed text-foreground/90 space-y-3">
      {blocks.map((b, idx) => {
        const key = `b${idx}`;
        switch (b.type) {
          case "h": {
            const Tag = (`h${Math.min(b.level, 6)}`) as keyof React.JSX.IntrinsicElements;
            return <Tag key={key} className={HEADING_CLASS[b.level] ?? HEADING_CLASS[3]}>{renderInline(b.text, key)}</Tag>;
          }
          case "ul":
            return (
              <ul key={key} className="list-disc pl-5 space-y-1 marker:text-muted-foreground/60">
                {b.items.map((it, j) => <li key={`${key}-${j}`}>{renderInline(it, `${key}-${j}`)}</li>)}
              </ul>
            );
          case "ol":
            return (
              <ol key={key} className="list-decimal pl-5 space-y-1 marker:text-muted-foreground/60">
                {b.items.map((it, j) => <li key={`${key}-${j}`}>{renderInline(it, `${key}-${j}`)}</li>)}
              </ol>
            );
          case "code":
            return (
              <pre key={key} className="rounded-lg bg-input border border-border p-3 overflow-x-auto text-[13px] font-mono leading-relaxed">
                <code>{b.lines.join("\n")}</code>
              </pre>
            );
          case "quote":
            return (
              <blockquote key={key} className="border-l-2 border-border pl-3 text-muted-foreground italic">
                {b.lines.map((l, j) => <p key={`${key}-${j}`}>{renderInline(l, `${key}-${j}`)}</p>)}
              </blockquote>
            );
          case "hr":
            return <hr key={key} className="border-border/60" />;
          case "p":
          default:
            return <p key={key} className="whitespace-pre-wrap">{renderInline((b as { text: string }).text, key)}</p>;
        }
      })}
    </div>
  );
}
