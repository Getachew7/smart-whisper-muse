/**
 * Turns the file names an answer cites into small numbers, "[Source: `Plan.docx`]" -> 1.
 * A name that is part of a sentence ("According to Plan.docx, ...") stays, or the sentence
 * would lose a word. Names in code blocks and in the app's own notes stay too.
 */
export interface Numbered {
  /** The answer, with each citation replaced by OPEN + numbers + CLOSE. */
  text: string;
  /** Cited files in order of first mention: number 1 is files[0]. */
  files: string[];
}

const OPEN = "\uE000";
const CLOSE = "\uE001";
/** Splits text at the citations; every second part is a list like "1,3". */
export const CITATION = /\uE000([\d,]+)\uE001/;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Notes the app adds under an answer, after a line. They speak about files by name. */
const NOTES =
  /\n\n---\n\n\*\*(?:Read in part|Read from pictures|Not searched|Not everything was read|Partial read|Not used in this answer|Check this file|This answer was cut off)/;

export function numberCitations(content: string, names: string[]): Numbered {
  const said = content.toLowerCase();
  // Longest first, so that "Plan (1).docx" isn't read as "Plan".
  const known = [...new Set(names)]
    .filter((n) => n.length > 3 && said.includes(n.toLowerCase()))
    .sort((a, b) => b.length - a.length);
  if (!known.length) return { text: content, files: [] };

  const notesAt = content.search(NOTES);
  const answer = notesAt < 0 ? content : content.slice(0, notesAt);
  const notes = notesAt < 0 ? "" : content.slice(notesAt);

  const one = `(?:${known.map(escape).join("|")})`;
  const file = `[*_\`"“]*${one}[*_\`"”]*`;
  const list = `${file}(?:\\s*(?:,|;|&|\\band\\b)\\s*${file})*`;
  const lead = "(?:(?:sources?|see|from|ref(?:erence)?s?)\\s*:?\\s*)?";
  const files: string[] = [];
  const byName = new Map(known.map((n) => [n.toLowerCase(), n]));
  const find = new RegExp(one, "gi");
  const mark = (text: string) => {
    const numbers = (text.match(find) ?? []).map((n) => {
      const name = byName.get(n.toLowerCase())!;
      if (!files.includes(name)) files.push(name);
      return files.indexOf(name) + 1;
    });
    return `${OPEN}${[...new Set(numbers)].join(",")}${CLOSE}`;
  };

  const text = answer
    .split(/(```[\s\S]*?(?:```|$))/)
    .map((part, i) => {
      if (i % 2) return part;
      return (
        part
          // [Plan.docx](Plan.docx): a link to nowhere, which models write for a citation.
          .replace(new RegExp(`\\[(${file})\\]\\((?!\\s)[^)\\n]*\\)`, "gi"), "[$1]")
          .replace(new RegExp(`[ \\t]*[*_]*(?:\\[\\s*${lead}${list}\\s*\\]|\\(\\s*${lead}${list}\\s*\\))[*_]*`, "gi"), mark)
          .replace(new RegExp(`[ \\t]*\\(\\s*(${OPEN}[\\d,]+${CLOSE})\\s*\\)`, "g"), "$1")
          // A table cell with nothing but file names.
          .replace(new RegExp(`(\\|\\s*)(${list})(?=\\s*\\|)`, "gi"), (_m, bar: string, l: string) => bar + mark(l))
          // A closing line with only the list of sources: that list is under the answer anyway.
          .replace(new RegExp(`^[ \\t]*[*_]*sources?[*_]*\\s*:?[*_]*\\s*${list}\\.?[ \\t]*$`, "gim"), mark)
          .replace(new RegExp(`(?:^|\\n)[ \\t]*(?:${OPEN}[\\d,]+${CLOSE}[ \\t.]*)+(?=\\n|$)`, "g"), "")
      );
    })
    .join("");
  return { text: text + notes, files };
}
