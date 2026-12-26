import { findPassages, prepare, squash, type Target } from "@/lib/cite";

/**
 * Marks cited passages in a document that is already on screen. The words are shaded with
 * the CSS Custom Highlight API, which doesn't touch the page's elements, so React and the
 * original file's own formatting are left alone. Browsers without it still get the shaded
 * paragraph or row.
 */
export interface Marks {
  /** One per passage: where to scroll to. */
  ranges: Range[];
  approx: boolean;
  setActive: (i: number) => void;
  clear: () => void;
}

const ALL = "mv-cited";
const NOW = "mv-cited-now";
const BLOCK = "mv-cited-block";
export const MARK_CSS = `
::highlight(${ALL}) { background-color: rgba(234, 179, 8, 0.2); }
::highlight(${NOW}) { background-color: rgba(234, 179, 8, 0.3); }
.${BLOCK}:not(tr) { background-color: color-mix(in srgb, var(--source) 55%, transparent); box-shadow: -10px 0 0 color-mix(in srgb, var(--source) 55%, transparent), -12px 0 0 var(--source-foreground); border-radius: 1px; }
li.${BLOCK} { box-shadow: none; }
tr.${BLOCK} > td, tr.${BLOCK} > th { background-color: var(--source) !important; }
`;

/** Groups the text in `root` by the element (or key) that `unitOf` gives for it. */
function collect(root: HTMLElement, unitOf: (el: HTMLElement) => unknown) {
  const units: { key: unknown; nodes: Text[] }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const parent = node.parentElement;
    if (!parent || !node.data.trim() || parent.closest("style, script, [data-no-cite]")) continue;
    const key = unitOf(parent);
    if (!key) continue;
    const last = units[units.length - 1];
    if (last && last.key === key) last.nodes.push(node);
    else units.push({ key, nodes: [node] });
  }
  return units;
}

export function markPassages(root: HTMLElement, target: Target, unitOf: (el: HTMLElement) => unknown): Marks {
  const units = collect(root, unitOf);
  // Spaces keep "Name" and "Amount" in neighbouring cells apart; they are dropped when comparing.
  const doc = prepare(units.map((u) => u.nodes.map((n) => n.data).join(" ")));
  const passages = findPassages(doc, target);

  // Where a letter of the squashed text sits on the page.
  const place = (unit: number, offset: number, end: boolean): [Text, number] | null => {
    let left = offset;
    for (const node of units[unit].nodes) {
      const size = squash(node.data).length;
      if (left < size || (end && left === size && size > 0)) {
        let seen = 0;
        for (let i = 0; i < node.data.length; i++) {
          const n = squash(node.data[i]).length;
          if (!end && n && seen === left) return [node, i];
          seen += n;
          if (end && n && seen >= left) return [node, i + 1];
        }
      }
      left -= size;
    }
    return null;
  };
  const unitAt = (at: number) => {
    let i = 0;
    while (i + 1 < units.length && doc.starts[i + 1] <= at) i++;
    return i;
  };

  const blocks = new Set<HTMLElement>();
  const groups: Range[][] = [];
  for (const p of passages) {
    const ranges: Range[] = [];
    for (const [from, to] of p.spans) {
      // One range per unit: a range across table rows would shade everything in between.
      for (let u = unitAt(from); u < units.length && doc.starts[u] < to; u++) {
        const a = place(u, Math.max(from, doc.starts[u]) - doc.starts[u], false);
        const b = place(u, Math.min(to, doc.starts[u + 1]) - doc.starts[u], true);
        if (!a || !b) continue;
        const range = document.createRange();
        range.setStart(...a);
        range.setEnd(...b);
        ranges.push(range);
      }
    }
    if (!ranges.length) continue;
    groups.push(ranges);
    for (const u of p.units) {
      const el = units[u].key;
      // Not a wall of text: there, the shaded words alone show the place.
      if (el instanceof HTMLElement && doc.starts[u + 1] - doc.starts[u] <= 600) blocks.add(el);
    }
  }
  blocks.forEach((el) => el.classList.add(BLOCK));

  const registry = typeof CSS !== "undefined" && "highlights" in CSS ? CSS.highlights : null;
  if (registry && groups.length) registry.set(ALL, new Highlight(...groups.flat()));
  return {
    ranges: groups.map((g) => g[0]),
    approx: passages.length > 0 && passages.every((p) => p.approx),
    setActive: (i) => {
      if (registry && groups[i]) registry.set(NOW, new Highlight(...groups[i]));
    },
    clear: () => {
      blocks.forEach((el) => el.classList.remove(BLOCK));
      registry?.delete(ALL);
      registry?.delete(NOW);
    },
  };
}

/** Brings a passage to the upper middle of `scroller`, and sideways into view in a wide table. */
export function scrollToRange(scroller: HTMLElement, range: Range) {
  const el = range.startContainer.parentElement;
  const wide = el?.closest<HTMLElement>("[data-wide]");
  if (wide) {
    const r = range.getBoundingClientRect();
    const box = wide.getBoundingClientRect();
    if (r.left < box.left || r.right > box.right) wide.scrollLeft += r.left - box.left - 40;
  }
  const r = range.getBoundingClientRect();
  const box = scroller.getBoundingClientRect();
  // Below whatever stays on top while scrolling, such as the player of a recording.
  const pinned = scroller.querySelector<HTMLElement>("[data-pinned]")?.offsetHeight ?? 0;
  scroller.scrollTop += r.top - box.top - Math.max(box.height * 0.35, Math.min(pinned + 48, box.height * 0.8));
}
