/**
 * Finds a cited passage in a document, whatever kind of file it is.
 *
 * The quoted text comes from the text MindVault extracted at upload, and the viewer shows the
 * original file, so the two differ in spacing, bullets, currency signs and the like. Only
 * letters and digits are compared. A document is a list of units: paragraphs, table rows or
 * lines, each one string.
 */
import type { ProvenanceClaim } from "@/lib/api/mindvault";

export interface Passage {
  /** Start and end in the document's letters and digits; empty for a match by meaning. */
  spans: [number, number][];
  units: number[];
  /** 1 for a literal match, less for one by meaning. */
  score: number;
  /** Found by its words, not letter for letter. */
  approx: boolean;
}

export interface Target {
  /** Text quoted from the document. */
  targets: string[];
  /** What the answer says, for when nothing is quoted: the closest passage is looked up. */
  about: string[];
}

const LETTER = /[\p{L}\p{N}]/u;
export const squash = (s: string) => Array.from(s.normalize("NFC").toLowerCase()).filter((c) => LETTER.test(c)).join("");

const STOP = new Set(
  ("a an the and or but of to in on at by for from with without into onto as is are was were be been being it its this " +
    "that these those they their them he his she her we our us you your i which who whom what when where how there here " +
    "has have had do does did will would can could should may might must not no than then also such each any all some " +
    "more most other only very just about over under between during after before while so if source sources based " +
    "provided document documents file files").split(" "),
);

const stem = (w: string) =>
  w.length > 4 ? w.replace(/(?:ations?|ments?|ings?|ers?|ed|es|s|e|ly)$/, "") || w : w;

/** The words that carry a sentence's meaning, with where each stands in the squashed text. */
function words(s: string): { word: string; at: number; length: number }[] {
  const out: { word: string; at: number; length: number }[] = [];
  let at = 0;
  for (const m of s.normalize("NFC").toLowerCase().matchAll(/\d+(?:[.,]\d+)+(?![\p{L}\p{N}])|[\p{L}\p{N}]+/gu)) {
    const length = Array.from(m[0].replace(/[.,]/g, "")).length;
    // 1,234.50 and 1234.5 are the same amount.
    const word = /^\d[\d.,]*[.,]\d+$/.test(m[0]) ? String(Number(m[0].replace(/,/g, ""))) : stem(m[0]);
    if (!STOP.has(m[0]) && (length > 1 || /\d/.test(m[0]))) out.push({ word, at, length });
    at += length;
  }
  return out;
}

export interface Prepared {
  text: string;
  /** Where each unit starts in `text`; one more entry marks the end. */
  starts: number[];
  units: { word: string; at: number; length: number }[][];
  /** In how many units each word appears. */
  spread: Map<string, number>;
}

export function prepare(units: string[]): Prepared {
  const starts: number[] = [];
  let text = "";
  for (const u of units) {
    starts.push(text.length);
    text += squash(u);
  }
  starts.push(text.length);
  const split = units.map(words);
  const spread = new Map<string, number>();
  for (const u of split) for (const w of new Set(u.map((x) => x.word))) spread.set(w, (spread.get(w) ?? 0) + 1);
  return { text, starts, units: split, spread };
}

function unitsIn(doc: Prepared, from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < doc.units.length; i++)
    if (doc.starts[i] < to && doc.starts[i + 1] > from) out.push(i);
  return out;
}

/** Letter for letter, inside one unit or running over several. */
function exact(doc: Prepared, target: string): Passage | null {
  const t = squash(target.replace(/(?:…|\.{3})\s*$/, ""));
  if (t.length < 4) return null;
  // Short text ("Pending") must be a whole unit, or it would match in the middle of a word.
  let from = doc.text.indexOf(t);
  if (t.length < 12) while (from >= 0 && !doc.starts.includes(from)) from = doc.text.indexOf(t, from + 1);
  if (from >= 0) return { spans: [[from, from + t.length]], units: unitsIn(doc, from, from + t.length), score: 1, approx: false };
  // A long quote the original lays out differently: the units it is made of.
  if (t.length < 80) return null;
  const inside: number[] = [];
  for (let i = 0; i < doc.units.length; i++) {
    const u = doc.text.slice(doc.starts[i], doc.starts[i + 1]);
    if (u.length >= 12 && t.includes(u)) inside.push(i);
  }
  return inside.length
    ? { spans: inside.map((i) => [doc.starts[i], doc.starts[i + 1]]), units: inside, score: 1, approx: false }
    : null;
}

// "April 8, 2026" and "2026-04-08" lead to a note's date line, not to what the answer is about.
const DATE = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*20\d\d)?\b|\b20\d\d-\d\d-\d\d\b/gi;

/** The unit that shares the most telling words with `text`, or null if none is close. */
function closest(doc: Prepared, text: string, enough: number): Passage | null {
  const undated = words(text.replace(DATE, " "));
  const wanted = new Set((undated.length > 1 ? undated : words(text)).map((w) => w.word));
  if (!wanted.size) return null;
  // A word found in few units says more than one found everywhere, and a name more than a word.
  const names = new Set(words((text.match(/\p{Lu}[\p{L}\p{N}]+/gu) ?? []).join(" ")).map((w) => w.word));
  const weight = (w: string) => Math.log(1 + doc.units.length / (doc.spread.get(w) ?? 0.5)) * (names.has(w) ? 1.8 : 1);
  const total = [...wanted].reduce((sum, w) => sum + weight(w), 0);
  let best = -1;
  let bestScore = 0;
  let bestShared = 0;
  doc.units.forEach((u, i) => {
    const shared = new Set(u.map((x) => x.word).filter((w) => wanted.has(w)));
    if (!shared.size) return;
    const score = [...shared].reduce((sum, w) => sum + weight(w), 0) / total - 0.0005 * u.length;
    if (score > bestScore) [best, bestScore, bestShared] = [i, score, shared.size];
  });
  if (best < 0 || bestScore < enough || (bestShared < 2 && wanted.size > 1)) return null;
  const start = doc.starts[best];
  const spans = doc.units[best]
    .filter((x) => wanted.has(x.word))
    .map((x): [number, number] => [start + x.at, start + x.at + x.length]);
  return { spans, units: [best], score: bestScore, approx: true };
}

/** Every cited passage in the document, in reading order. */
export function findPassages(doc: Prepared, { targets, about }: Target): Passage[] {
  const found: Passage[] = [];
  const add = (p: Passage | null) => {
    if (p && !found.some((f) => f.units[0] === p.units[0] && f.spans[0][0] <= p.spans[0][0] && f.spans[0][1] >= p.spans[0][1]))
      found.push(p);
  };
  for (const t of targets) {
    const p = exact(doc, t) ?? closest(doc, t, 0.5);
    // Nearly every word of a quote: the same row, with "$2.20" for 2.2, not a guess.
    add(p && p.score > 0.8 ? { ...p, approx: false } : p);
  }
  if (!found.length) for (const a of about) add(closest(doc, a, 0.3));
  return found.sort((a, b) => a.spans[0][0] - b.spans[0][0]);
}

/* ---- what a click on a citation should look for ---- */

export interface CitedMessage {
  content: string;
  claims?: ProvenanceClaim[];
}

const quoted = (c: ProvenanceClaim) => (c.excerpts?.length ? c.excerpts : c.excerpt ? [c.excerpt] : []);
const FILE = /[\w()\-. ]*?\w\.(?:docx?|pdf|md|txt|pptx?|xlsx?|xlsm|csv|json|mp3|mp4|wav|m4a|mov|png|jpe?g|webp)\b/gi;
const plain = (s: string) =>
  s.replace(FILE, " ").replace(/\b(?:sources?|see|from|in)\s*:?\s*[`[\](),;\s]*$/i, " ").replace(/[*_`#>[\]|]+/g, " ").replace(/\s+/g, " ").trim();

/** Notes the app adds under an answer. They name files without citing a passage. */
const APP_NOTE = /^\W*(?:Read in part|Read from pictures|Not searched|Not everything was read|Partial read|Not used in this answer|This answer was cut off)/i;

const isFrom = (c: ProvenanceClaim, id: string, name: string) =>
  c.source_id ? c.source_id === id : c.source.toLowerCase() === name.toLowerCase();

/** "According to Plan.docx, the team ...": the statement comes after the citation. */
function following(claims: ProvenanceClaim[], said: string, after: string) {
  const all = said + squash(plain(after));
  return claims
    .map((c) => ({ c, text: squash(plain(c.claim)) }))
    .map((x) => ({ ...x, at: x.text.length > 3 ? all.indexOf(x.text) : -1 }))
    .filter((x) => x.at >= 0 && x.at + x.text.length > said.length)
    .sort((a, b) => a.at - b.at)[0]?.c;
}

/** For a file named inside an answer: `before` and `after` are the text around it. */
export function targetAt(msg: CitedMessage, file: { id: string; name: string }, before: string, after: string): Target {
  if (APP_NOTE.test(before)) return { targets: [], about: [] };
  if (/^\W*Check this file/i.test(before)) {
    const said = /[“"]([^”"]+)[”"]/.exec(after);
    return { targets: said ? [said[1]] : [], about: [] };
  }
  const said = squash(plain(before));
  // The last statement before the citation is the one it belongs to.
  const mine = (msg.claims ?? [])
    .map((c) => ({ c, at: said.lastIndexOf(squash(plain(c.claim))) }))
    .filter((x) => x.at >= 0 && squash(plain(x.c.claim)).length > 3)
    .sort((a, b) => b.at - a.at)[0]?.c ?? following(msg.claims ?? [], said, after);
  if (mine && isFrom(mine, file.id, file.name) && quoted(mine).length) return { targets: quoted(mine), about: [mine.claim] };
  if (mine) return { targets: [], about: [plain(mine.claim)] };
  const sentences = plain(before).split(/(?<=[.!?])\s+/).filter((x) => x.split(" ").length > 2);
  const about = sentences.length ? sentences[sentences.length - 1] : plain(after).split(/(?<=[.!?])\s+/)[0] ?? "";
  return { targets: [], about: about ? [about] : [] };
}

/** For a source listed under an answer: everything the answer took from it. */
export function targetsOf(msg: CitedMessage, file: { id: string; name: string; passages?: string[] }): Target {
  const claims = (msg.claims ?? []).filter((c) => c.status !== "not_found" && isFrom(c, file.id, file.name));
  const about = msg.content
    .split(/\n+/)
    .filter((line) => line.toLowerCase().includes(file.name.toLowerCase()) && !APP_NOTE.test(line))
    .map(plain)
    .filter((x) => x.split(" ").length > 1);
  const targets = [...new Set(claims.flatMap(quoted))];
  return { targets: targets.length ? targets : about.length ? [] : file.passages ?? [], about };
}
