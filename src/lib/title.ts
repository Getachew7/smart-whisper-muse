const LONGEST = 60;

/** A name for a chat, from its first question. The backend saves the same one
 *  (title_of in app/routes/threads.py). */
export function titleOf(question: string): string {
  const text = question.split(/\s+/).filter(Boolean).join(" ");
  if (text.length <= LONGEST) return text;
  const start = text.slice(0, LONGEST + 1);
  const space = start.lastIndexOf(" ");
  return (space >= LONGEST / 2 ? start.slice(0, space) : text.slice(0, LONGEST)).replace(/[ ,;:.-]+$/, "") + "…";
}
