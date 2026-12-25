/**
 * Turns an Excel file into rows for the document viewer, showing each cell the way Excel
 * does: "$118.81" rather than 118.81000000000003, "Jul 2026" rather than 46204, and a merged
 * title across the columns it covers.
 */
export type SheetCell = { text: string; colSpan: number; rowSpan: number };
export type SheetView = { name: string; rows: SheetCell[][] };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function readSheets(XLSX: any, data: ArrayBuffer | Uint8Array): SheetView[] {
  // The default short date follows the US order (1/5/26); this one can't be misread.
  const book = XLSX.read(data, { type: "array", dateNF: "yyyy-mm-dd" });
  return (book.SheetNames as string[]).map((name) => ({
    name,
    rows: toRows(XLSX, book.Sheets[name] ?? {}),
  }));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toRows(XLSX: any, sheet: any): SheetCell[][] {
  // Only cells that exist are visited: a sheet can claim a million rows and use ten.
  const texts = new Map<number, Map<number, string>>();
  let lastCol = -1;
  for (const ref of Object.keys(sheet)) {
    if (ref.startsWith("!")) continue;
    const text = String(XLSX.utils.format_cell(sheet[ref]) ?? "").trim();
    if (!text) continue;
    const { r, c } = XLSX.utils.decode_cell(ref);
    if (!texts.has(r)) texts.set(r, new Map());
    texts.get(r)!.set(c, text);
    lastCol = Math.max(lastCol, c);
  }
  const kept = [...texts.keys()].sort((a, b) => a - b); // empty rows are left out

  const spans = new Map<string, { colSpan: number; rowSpan: number }>();
  const covered = new Set<string>();
  for (const { s, e } of (sheet["!merges"] ?? []) as {
    s: { r: number; c: number };
    e: { r: number; c: number };
  }[]) {
    if (!texts.get(s.r)?.has(s.c)) continue;
    const right = Math.min(e.c, lastCol);
    const rows = kept.filter((r) => r >= s.r && r <= e.r);
    spans.set(`${s.r},${s.c}`, { colSpan: right - s.c + 1, rowSpan: rows.length });
    for (const r of rows)
      for (let c = s.c; c <= right; c++) if (r !== s.r || c !== s.c) covered.add(`${r},${c}`);
  }

  return kept.map((r) => {
    const row: SheetCell[] = [];
    for (let c = 0; c <= lastCol; c++) {
      if (covered.has(`${r},${c}`)) continue;
      row.push({ text: texts.get(r)!.get(c) ?? "", ...(spans.get(`${r},${c}`) ?? { colSpan: 1, rowSpan: 1 }) });
    }
    return row;
  });
}
