import { useEffect, useRef, useState } from "react";
import * as api from "@/lib/api/mindvault";
import { findPassages, prepare, type Target } from "@/lib/cite";

const CSS_TEXT = `
.mv-pdf-page { position: relative; margin: 0 auto 12px; background: #fff; box-shadow: 0 0 0 1px var(--border); }
.mv-pdf-page canvas { display: block; width: 100%; height: 100%; }
.mv-pdf-page .textLayer { position: absolute; inset: 0; overflow: clip; line-height: 1; text-size-adjust: none; transform-origin: 0 0; }
.mv-pdf-page .textLayer :is(span, br) { color: transparent; position: absolute; white-space: pre; cursor: text; transform-origin: 0% 0%; }
`;

/**
 * A PDF drawn page by page, so that a passage in it can be marked and scrolled to, which the
 * browser's own PDF viewer doesn't allow. Used only when a citation is opened. Pages are
 * drawn as they come into view; those with the passage are drawn first.
 *
 * onReady(true) once the cited pages are on screen, onReady(false) if the passage isn't in
 * the text (a scan, for instance) or the file can't be read: the caller then shows the
 * browser's viewer.
 */
export function PdfPages({ url, target, onReady }: { url: string; target: Target; onReady: (found: boolean) => void }) {
  const host = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(true);
  const done = useRef(onReady);
  done.current = onReady;

  useEffect(() => {
    let stopped = false;
    let destroy: (() => void) | undefined;
    let watcher: IntersectionObserver | undefined;
    const root = host.current;
    (async () => {
      const [pdfjs, worker, file] = await Promise.all([
        import("pdfjs-dist"),
        import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
        api.apiFetch(url).then((r) => {
          if (!r.ok) throw new Error(`${r.status}`);
          return r.arrayBuffer();
        }),
      ]);
      if (stopped) return;
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const task = pdfjs.getDocument({ data: file, isEvalSupported: false });
      destroy = () => void task.destroy();
      const pdf = await task.promise;
      type Page = Awaited<ReturnType<typeof pdf.getPage>>;
      const pages: { page: Page; content: Awaited<ReturnType<Page["getTextContent"]>> }[] = [];
      for (let n = 1; n <= pdf.numPages && !stopped; n++) {
        const page = await pdf.getPage(n);
        pages.push({ page, content: await page.getTextContent() });
      }
      if (stopped || !host.current) return;

      const lines: string[] = [];
      const pageOf: number[] = [];
      pages.forEach(({ content }, i) => {
        let line = "";
        for (const item of content.items) {
          if (!("str" in item)) continue;
          line += item.str + (item.hasEOL ? "" : " ");
          if (item.hasEOL) {
            lines.push(line);
            pageOf.push(i);
            line = "";
          }
        }
        lines.push(line);
        pageOf.push(i);
      });
      const cited = new Set(findPassages(prepare(lines), target).flatMap((p) => p.units.map((u) => pageOf[u])));
      if (!cited.size) return done.current(false);

      const width = Math.max(280, host.current.clientWidth);
      const drawn = new Set<number>();
      const boxes = pages.map(({ page }) => {
        const size = page.getViewport({ scale: 1 });
        const box = document.createElement("div");
        box.className = "mv-pdf-page";
        box.style.width = `${width}px`;
        box.style.height = `${(size.height / size.width) * width}px`;
        host.current!.append(box);
        return box;
      });
      const draw = async (i: number) => {
        if (drawn.has(i) || stopped) return;
        drawn.add(i);
        const { page, content } = pages[i];
        const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
        const sharp = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width * sharp);
        canvas.height = Math.floor(viewport.height * sharp);
        const layer = document.createElement("div");
        layer.className = "textLayer";
        boxes[i].style.setProperty("--scale-factor", String(viewport.scale));
        boxes[i].append(canvas, layer);
        await Promise.all([
          page.render({
            canvasContext: canvas.getContext("2d")!,
            viewport,
            transform: sharp === 1 ? undefined : [sharp, 0, 0, sharp, 0, 0],
          }).promise,
          new pdfjs.TextLayer({ textContentSource: content, container: layer, viewport }).render(),
        ]);
      };
      await Promise.all([...cited].slice(0, 12).map(draw));
      if (stopped) return;
      setLoading(false);
      watcher = new IntersectionObserver(
        (seen) => seen.forEach((s) => s.isIntersecting && void draw(boxes.indexOf(s.target as HTMLDivElement)).catch(() => {})),
        { rootMargin: "600px" },
      );
      boxes.forEach((b) => watcher!.observe(b));
      done.current(true);
    })().catch((e) => {
      console.warn("The PDF could not be drawn for the citation:", e);
      if (!stopped) done.current(false);
    });
    return () => {
      stopped = true;
      watcher?.disconnect();
      destroy?.();
      root?.replaceChildren();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, JSON.stringify(target)]);

  return (
    <>
      <style>{CSS_TEXT}</style>
      {loading && <p data-no-cite className="py-6 text-sm text-muted-foreground">Finding the cited passage…</p>}
      <div ref={host} />
    </>
  );
}
