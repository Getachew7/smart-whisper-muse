/**
 * HTML made from someone's file, with everything that could act taken out. A file is shown
 * inside the app, so a script in it would run as whoever opens it, with their access.
 *
 * Kept: text, headings, lists, tables, web links and pictures stored inside the file.
 * Removed: scripts, event handlers, forms, frames, styling (it could draw a fake sign-in over
 * the app) and pictures from other sites (loading one tells that site who opened the file).
 */
export async function safeHtml(html: string): Promise<string> {
  const { default: DOMPurify } = await import("dompurify");
  const purifier = DOMPurify(window);
  purifier.addHook("afterSanitizeAttributes", (el) => {
    if (el.tagName === "A") {
      const href = el.getAttribute("href") ?? "";
      if (/^(https?:|mailto:)/i.test(href)) {
        el.setAttribute("target", "_blank");
        el.setAttribute("rel", "noopener noreferrer");
      } else if (!href.startsWith("#")) {
        el.removeAttribute("href");
      }
    }
    if (el.tagName === "IMG" && !/^data:image\/(?!svg)/i.test(el.getAttribute("src") ?? "")) {
      el.replaceWith(`[picture not shown${el.getAttribute("alt") ? `: ${el.getAttribute("alt")}` : ""}]`);
    }
  });
  return purifier.sanitize(html, {
    ALLOWED_TAGS: [
      "a", "b", "blockquote", "br", "code", "dd", "del", "div", "dl", "dt", "em", "h1", "h2", "h3",
      "h4", "h5", "h6", "hr", "i", "img", "li", "ol", "p", "pre", "s", "span", "strong", "sub",
      "sup", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul",
    ],
    ALLOWED_ATTR: ["align", "alt", "colspan", "href", "id", "rowspan", "src", "start", "title"],
    ALLOW_DATA_ATTR: false,
  });
}
