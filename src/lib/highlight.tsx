import { ReactNode } from "react";

// --- Source highlighting ---------------------------------------------------
// Shared by the chat source popover and the in-context document reader.
// Retrieval here is semantic (embeddings), so there are no server-side keyword
// spans to rely on. To show *why* a passage was pulled, we highlight the
// content-words from the user's question inside the grounding passage. This is
// purely a visual aid over the verbatim text — it changes nothing server-side.
const HL_STOP = new Set([
  "the","a","an","and","or","but","of","to","in","on","at","for","with","about","into","from","as","by","off","out","over","up",
  "did","do","does","is","are","was","were","be","been","being","have","has","had","get","got","make","made",
  "we","i","you","they","he","she","it","me","us","our","my","your","their","them","its","his","her",
  "ever","any","some","that","this","these","those","what","when","where","who","whom","how","why","which","whose",
  "there","here","than","then","so","if","not","no","yes","all","also","more","most","much","many","such","same","own",
  "can","could","would","should","will","shall","may","might","must","just","please","tell","know","need","want","let",
  "during","again","once","only","very","really","still","even","because","while","after","before","between","each","both",
]);

export function buildHighlightRegex(query?: string): RegExp | null {
  if (!query) return null;
  const terms = Array.from(
    new Set((query.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter((t) => !HL_STOP.has(t))),
  );
  // light stemming: drop a trailing plural, then match back with an optional s/es
  const stems = Array.from(
    new Set(
      terms
        .map((t) => t.replace(/(?:es|s)$/, ""))
        .filter((t) => t.length >= 3)
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    ),
  );
  if (!stems.length) return null;
  return new RegExp(`\\b(${stems.join("|")})(?:es|s)?\\b`, "gi");
}

export function HighlightedText({ text, re }: { text: string; re: RegExp | null }) {
  if (!re) return <>{text}</>;
  const nodes: ReactNode[] = [];
  let last = 0;
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    nodes.push(
      <mark
        key={`${m.index}-${m[0]}`}
        className="rounded-[2px] bg-source px-0.5 font-medium text-source-foreground"
      >
        {m[0]}
      </mark>,
    );
    last = m.index + m[0].length;
    if (m.index === re.lastIndex) re.lastIndex++; // guard against zero-width matches
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}
