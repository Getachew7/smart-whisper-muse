/**
 * Reads the Markdown that language models write. Used for answers on screen and for the PDF
 * export, so both show the same. Not all of Markdown: only what turns up in answers.
 *
 * The first rule is to never change what an answer says. A mark that is not clearly
 * formatting, as in "2 * 3 * 4", "x**2" or "user_name", stays as it is.
 */

export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong" | "em"; children: Inline[] }
  | { type: "br" };

export interface Item {
  /** The number written in front, in a numbered list. */
  number?: number;
  text: string;
  children: Block[];
}

export type Block =
  | { type: "h"; level: number; text: string }
  | { type: "ul" | "ol"; items: Item[] }
  | { type: "code"; lang: string; text: string }
  | { type: "quote"; children: Block[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "p"; text: string }
  | { type: "hr" };

/* ---- formulas: LaTeX to plain text ---------------------------------------------- */

const SYMBOLS: Record<string, string> = {
  rightarrow: "→", longrightarrow: "→", to: "→", mapsto: "↦", Rightarrow: "⇒", Longrightarrow: "⇒", implies: "⇒",
  leftarrow: "←", longleftarrow: "←", Leftarrow: "⇐", leftrightarrow: "↔", Leftrightarrow: "⇔", iff: "⇔",
  uparrow: "↑", downarrow: "↓",
  times: "×", div: "÷", cdot: "·", ast: "∗", pm: "±", mp: "∓",
  leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", equiv: "≡", sim: "∼", propto: "∝",
  lt: "<", gt: ">", in: "∈", infty: "∞", sum: "∑", prod: "∏", int: "∫", partial: "∂", nabla: "∇",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", theta: "θ", lambda: "λ", mu: "μ",
  nu: "ν", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Delta: "Δ", Gamma: "Γ", Theta: "Θ", Lambda: "Λ", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω", Pi: "Π",
  bullet: "•", star: "★", dots: "…", ldots: "…", cdots: "⋯", quad: " ", qquad: " ",
};
const WORDS = "text|textbf|textit|mathrm|mathbf|mathit|mathsf|operatorname|mbox";
const KNOWN = new RegExp(`\\\\(?:${Object.keys(SYMBOLS).join("|")}|${WORDS}|[dt]?frac|sqrt|left|right)(?![a-zA-Z])`);
/** Outside a formula only these are read as symbols; "\to" and "\in" also occur in file paths. */
const LOOSE = /(?<![\w:\\])\\(rightarrow|longrightarrow|leftarrow|leftrightarrow|Rightarrow|Leftarrow|uparrow|downarrow|times|cdot|leq|geq|neq|approx|equiv|infty|ldots|cdots)(?![\w\\])/g;

const GROUP = "\\{((?:[^{}]|\\{[^{}]*\\})*)\\}";
/** Brackets, unless it is a single number or word: a+b -> (a+b). */
const whole = (s: string) => (/^[\w.,%$]*$/.test(s.trim()) ? s.trim() : `(${s.trim()})`);

function formula(tex: string): string {
  let s = tex.replace(/\\\\/g, " ").replace(/\\([%$&#_])/g, "$1").replace(/\\[,;:! ]/g, " ");
  // From the inside out, as one fraction can hold another.
  for (let last = ""; last !== s; ) {
    last = s;
    s = s
      .replace(new RegExp(`\\\\(?:${WORDS})\\s*${GROUP}`, "g"), "$1")
      .replace(new RegExp(`\\\\[dt]?frac\\s*${GROUP}\\s*${GROUP}`), (_m, a: string, b: string) => `${whole(formula(a))} / ${whole(formula(b))}`)
      .replace(new RegExp(`\\\\sqrt\\s*${GROUP}`), (_m, a: string) => `√(${formula(a)})`)
      .replace(new RegExp(`\\^${GROUP}`), (_m, a: string) => `^${whole(formula(a))}`)
      .replace(new RegExp(`_${GROUP}`), (_m, a: string) => `_${formula(a)}`);
  }
  return s
    .replace(/\\(?:left|right)(?![a-zA-Z])\.?/g, "")
    .replace(/\\([a-zA-Z]+)/g, (m, name: string) => SYMBOLS[name] ?? m)
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Formulas between $ signs, \( \) or \[ \]. "$5" and "C:\temp" are left alone. */
function formulas(text: string): string {
  if (!/[$\\]/.test(text)) return text;
  const read = (m: string, tex: string) => (KNOWN.test(tex) || /[\^_]\{/.test(tex) ? formula(tex) : m);
  return text
    .replace(/\$\$([^$]+)\$\$/g, (_m, tex: string) => formula(tex))
    .replace(/\\\[(.+?)\\\]/g, read)
    .replace(/\\\((.+?)\\\)/g, read)
    // "$5 and $6" is no formula: the signs touch it, or have a space on both sides.
    .replace(/\$(?!\s)([^$\n]+)(?<!\s)\$(?!\d)/g, read)
    .replace(/\$\s([^$\n]+)\s\$(?!\d)/g, read)
    .replace(LOOSE, (_m, name: string) => SYMBOLS[name]);
}

/* ---- inside a line ------------------------------------------------------------------ */

/**
 * Bold and italics. The marks must touch what they enclose, and an opening one may not follow
 * a letter or number: that is a multiplication, a power or a name.
 */
const MARKS = new RegExp(
  [
    String.raw`(?<![\w*\\])\*\*\*(?![\s*])(?<both>[^\n]+?)(?<![\s*\\])\*\*\*(?!\*)`,
    String.raw`(?<![\w*\\])\*\*(?![\s*])(?<strong>(?:(?!\*\*)[^\n])+?|[^\n]+?\*)(?<![\s\\])\*\*(?!\*)`,
    String.raw`(?<![\w*\\])\*(?![\s*])(?<em>[^*\n]+?)(?<![\s\\])\*(?![\w*])`,
    String.raw`(?<![\w\\])_(?![\s_])(?<under>[^_\n]+?)(?<![\s\\])_(?!\w)`,
  ].join("|"),
  "g",
);

/** "user\_name" -> "user_name", but not in a path such as C:\data\_old. */
const literal = (s: string) =>
  s.includes("\\") ? s.replace(/\S+/g, (w) => (/^\W?[A-Za-z]:\\|^\W?\\\\/.test(w) ? w : w.replace(/\\([*_`#])/g, "$1"))) : s;

function marks(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(MARKS)) {
    if (m.index > last) out.push({ type: "text", text: literal(text.slice(last, m.index)) });
    const g = m.groups!;
    if (g.both) out.push({ type: "strong", children: [{ type: "em", children: marks(g.both) }] });
    else if (g.strong) out.push({ type: "strong", children: marks(g.strong) });
    else out.push({ type: "em", children: marks(g.em ?? g.under) });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: "text", text: literal(text.slice(last)) });
  return out;
}

export function parseInline(text: string): Inline[] {
  // Set code aside first: nothing in it is formatting. The stand-ins are private characters.
  const codes: string[] = [];
  const rest = text.replace(/(?<![`\\])(`+)(?!`)(.+?)(?<!`)\1(?!`)/g, (_m, _t, inside: string) => {
    const code = inside.replace(/\uE012/g, " ");
    codes.push(/^ .* $/.test(code) && code.trim() ? code.slice(1, -1) : code);
    return `\uE010${codes.length - 1}\uE011`;
  });
  const fill = (nodes: Inline[]): Inline[] =>
    nodes.flatMap((n): Inline[] => {
      if (n.type === "strong" || n.type === "em") return [{ ...n, children: fill(n.children) }];
      if (n.type !== "text") return [n];
      return n.text.split(/\uE010(\d+)\uE011/).flatMap((part, i): Inline[] => {
        if (i % 2) return [{ type: "code", text: codes[Number(part)] ?? "" }];
        // Models write <br> in table cells, where Markdown has no other line break.
        return part
          .split(/\s*(?:<br\s*\/?>|\uE012)\s*/i)
          .flatMap((t, k): Inline[] => [...(k ? [{ type: "br" } as const] : []), ...(t ? [{ type: "text", text: t } as const] : [])]);
      });
    });
  return fill(marks(formulas(rest)));
}

/* ---- lines to blocks ------------------------------------------------------------------ */

const FENCE = /^\s*(```+|~~~+)\s*([^`]*)$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*(?:-(?:\s*-){2,}|\*(?:\s*\*){2,}|_(?:\s*_){2,})\s*$/;
const QUOTE = /^\s*>\s?/;
// Not "+ 12%": there the plus is part of the text. Not "2026. ": a year is no list number.
const BULLET = /^(\s*)[-*•]\s+/;
const NUMBER = /^(\s*)(\d{1,3})[.)]\s+/;

const indentOf = (line: string) => /^\s*/.exec(line)![0].length;
const marker = (line: string) => (RULE.test(line) ? null : BULLET.exec(line) ?? NUMBER.exec(line));

/** "| a | b |" -> its cells. A | in `code` or after a backslash does not divide. */
function cells(line: string): string[] {
  const out = [""];
  let code = false;
  const s = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") {
      out[out.length - 1] += "|";
      i++;
      continue;
    }
    if (s[i] === "`") code = !code && s.indexOf("`", i + 1) > 0;
    if (s[i] === "|" && !code) out.push("");
    else out[out.length - 1] += s[i];
  }
  return out.map((c) => c.trim());
}
const isDivider = (line: string | undefined) =>
  !!line && line.includes("-") && cells(line).every((c) => /^:?-+:?$/.test(c.replace(/\s/g, "")));
const isTable = (lines: string[], i: number) => lines[i].includes("|") && lines[i + 1]?.includes("|") && isDivider(lines[i + 1]);

export function parseBlocks(source: string): Block[] {
  return blocksOf(source.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"));
}

/** Lists and quotes inside each other: deeper than this is not writing, and would never end. */
const DEEPEST = 12;

function blocksOf(lines: string[], depth = 0): Block[] {
  if (depth > DEEPEST) return [{ type: "p", text: joined(lines) }];
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const pad = indentOf(line);
      const code: string[] = [];
      for (i++; i < lines.length && !(lines[i].trim().startsWith(fence[1]) && !lines[i].trim().slice(fence[1].length).trim()); i++) {
        code.push(lines[i].slice(Math.min(pad, indentOf(lines[i]))));
      }
      i++; // the closing fence
      out.push({ type: "code", lang: fence[2].trim(), text: code.join("\n") });
      continue;
    }

    // A formula on lines of its own: $$ ... $$ or \[ ... \]
    const math = /^\s*(\$\$|\\\[)\s*(.*)$/.exec(line);
    if (math) {
      const end = math[1] === "$$" ? "$$" : "\\]";
      let to = i;
      let body = math[2];
      while (!body.includes(end) && to + 1 < lines.length && lines[to + 1].trim()) body += ` ${lines[++to].trim()}`;
      if (body.trim().endsWith(end)) {
        // As code marks are read before formulas, this text is not read a second time.
        out.push({ type: "p", text: `$$${body.trim().slice(0, -end.length)}$$` });
        i = to + 1;
        continue;
      }
    }

    if (RULE.test(line)) {
      out.push({ type: "hr" });
      i++;
      continue;
    }

    const h = HEADING.exec(line);
    if (h) {
      out.push({ type: "h", level: h[1].length, text: h[2] });
      i++;
      continue;
    }

    if (QUOTE.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) quote.push(lines[i++].replace(QUOTE, ""));
      out.push({ type: "quote", children: blocksOf(quote, depth + 1) });
      continue;
    }

    if (marker(line)) {
      const [list, next] = listFrom(lines, i, depth + 1);
      out.push(list);
      i = next;
      continue;
    }

    if (isTable(lines, i)) {
      const headers = cells(line);
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].includes("|") && !FENCE.test(lines[i]); i++) {
        const row = cells(lines[i]);
        while (row.length < headers.length) row.push("");
        rows.push(row);
      }
      out.push({ type: "table", headers, rows });
      continue;
    }

    const para = [line];
    for (i++; i < lines.length && lines[i].trim() && !starts(lines, i); i++) para.push(lines[i]);
    out.push({ type: "p", text: joined(para) });
  }
  return out;
}

/** Does this line begin something else than a paragraph? */
const starts = (lines: string[], i: number) =>
  FENCE.test(lines[i]) || RULE.test(lines[i]) || HEADING.test(lines[i]) || QUOTE.test(lines[i]) || !!marker(lines[i]) || isTable(lines, i);

/** Lines of one paragraph, with \uE012 for a line break (parseInline). Two spaces at the end ask for a new line, and "+ 12%" needs one. */
const joined = (lines: string[]) =>
  lines.map((l, i) => l.trim() + (i === lines.length - 1 ? "" : / {2,}$/.test(l) || /^\s*\+\s/.test(lines[i + 1]) ? "\uE012" : " ")).join("");

function listFrom(lines: string[], from: number, depth: number): [Block, number] {
  const first = marker(lines[from])!;
  const pad = first[1].length;
  const numbered = NUMBER.test(lines[from]);
  const items: Item[] = [];
  let written = 0; // the number the item before has in the text
  let i = from;
  while (i < lines.length) {
    const m = marker(lines[i]);
    // Models indent the points of one list unevenly: a space more or less is the same level.
    if (!m || NUMBER.test(lines[i]) !== numbered || Math.abs(m[1].length - pad) > 1) break;
    const body = [lines[i].slice(m[0].length)];
    let end = ++i; // just past the last line that has text
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        i++;
        continue;
      }
      const deeper = indentOf(line) > pad + 1;
      const goesOn = i === end && !starts(lines, i); // the same sentence, not indented
      if (!deeper && !goesOn) break;
      for (; end < i; end++) body.push("");
      body.push(line);
      end = ++i;
    }
    const number = numbered ? Number(m[2]) : undefined;
    // "1. 1. 1." is a way to write 1, 2, 3. Any other number is kept, also in a countdown.
    const again = items.length > 0 && number === written;
    items.push(item(body, again ? items[items.length - 1].number! + 1 : number, depth));
    written = number ?? 0;
    i = end;
    // A blank line may stand between two points of the same list.
    let next = i;
    while (next < lines.length && !lines[next].trim()) next++;
    if (next < lines.length && marker(lines[next])) i = next;
  }
  return [{ type: numbered ? "ol" : "ul", items }, i];
}

function item(body: string[], number: number | undefined, depth: number): Item {
  let n = 1;
  while (n < body.length && body[n].trim() && !starts(body, n)) n++;
  const rest = body.slice(n);
  const pad = Math.min(...rest.filter((l) => l.trim()).map(indentOf));
  return { number, text: joined(body.slice(0, n)), children: rest.length ? blocksOf(rest.map((l) => l.slice(Math.min(pad, indentOf(l)))), depth) : [] };
}

/* ---- as HTML, for the PDF export ---------------------------------------------------------- */

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const inlineHtml = (text: string): string => nodesHtml(parseInline(text));
const nodesHtml = (nodes: Inline[]): string =>
  nodes
    .map((n) =>
      n.type === "br"
        ? "<br>"
        : n.type === "text"
        ? escapeHtml(n.text)
        : n.type === "code"
        ? `<code>${escapeHtml(n.text)}</code>`
        : `<${n.type}>${nodesHtml(n.children)}</${n.type}>`,
    )
    .join("");

export function markdownToHtml(source: string): string {
  return blocksHtml(parseBlocks(source));
}

function blocksHtml(blocks: Block[]): string {
  return blocks
    .map((b) => {
      switch (b.type) {
        case "h":
          return `<h${b.level}>${inlineHtml(b.text)}</h${b.level}>`;
        case "ul":
        case "ol":
          return `<${b.type}>${b.items
            .map((x) => `<li${x.number === undefined ? "" : ` value="${x.number}"`}>${inlineHtml(x.text)}${blocksHtml(x.children)}</li>`)
            .join("")}</${b.type}>`;
        case "code":
          return `<pre><code>${escapeHtml(b.text)}</code></pre>`;
        case "quote":
          return `<blockquote>${blocksHtml(b.children)}</blockquote>`;
        case "table": {
          const row = (tag: string, r: string[]) => `<tr>${r.map((c) => `<${tag}>${inlineHtml(c)}</${tag}>`).join("")}</tr>`;
          return `<table><thead>${row("th", b.headers)}</thead><tbody>${b.rows.map((r) => row("td", r)).join("")}</tbody></table>`;
        }
        case "hr":
          return "<hr>";
        default:
          return `<p>${inlineHtml(b.text)}</p>`;
      }
    })
    .join("\n");
}
