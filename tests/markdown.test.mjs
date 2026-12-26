// Checks that showing an answer never changes what it says. Run: npm test
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { transformWithEsbuild } from "vite";

const file = new URL("../src/lib/markdown.ts", import.meta.url);
const { code } = await transformWithEsbuild(await readFile(file, "utf8"), "markdown.ts", { format: "esm" });
const folder = await mkdtemp(join(tmpdir(), "mindvault-"));
await writeFile(join(folder, "markdown.mjs"), code);
const { markdownToHtml } = await import(pathToFileURL(join(folder, "markdown.mjs")).href);
await rm(folder, { recursive: true, force: true });

const html = (s) => markdownToHtml(s).replace(/\n/g, "");
const same = (cases) => {
  for (const [input, want] of cases) assert.equal(html(input), want, input);
};
const p = (s) => `<p>${s}</p>`;

test("sums, powers and names are not formatting", () => {
  for (const s of ["2 * 3 * 4 = 24", "2*3*4 = 24", "x**2 + y**2", "2 ** 3 ** 4", "a * b and *", "user_name and file_name_2.docx",
    "__init__ and _private", "5 * (a + b) * c", "volume * (Bid - Open) * size", "f(*args, **kwargs)", "C:\\data\\_old and C:\\temp",
    "It was $5 in C:\\temp and now $6.", "from $1,000 to $2,000", "$5 or 10%", "C:\\to\\in\\times", "3 _ 4 _ 5"]) {
    assert.equal(html(s), p(s), s);
  }
});

test("bold, italics and code", () => {
  same([
    ["**Total:** 5", p("<strong>Total:</strong> 5")],
    ["a *very* big _deal_", p("a <em>very</em> big <em>deal</em>")],
    ["***Note***", p("<strong><em>Note</em></strong>")],
    ["**2 * 3 = 6**", p("<strong>2 * 3 = 6</strong>")],
    ["**a *b* c**", p("<strong>a <em>b</em> c</strong>")],
    ["**`buy_pnl`** = `v * (a - b) * c`", p("<strong><code>buy_pnl</code></strong> = <code>v * (a - b) * c</code>")],
    ["`$\\times$` and ``a ` b``", p("<code>$\\times$</code> and <code>a ` b</code>")],
    ["user\\_name and 2 \\* 3", p("user_name and 2 * 3")],
    ["**ጌች** *ሰላም*", p("<strong>ጌች</strong> <em>ሰላም</em>")],
    ["one<br>two", p("one<br>two")],
    ["one  \ntwo\nthree", p("one<br>two three")],
    ["+ 12% growth\n+ 5% cost", p("+ 12% growth<br>+ 5% cost")],
    ["<script>x</script> & \"y\"", p("&lt;script&gt;x&lt;/script&gt; &amp; &quot;y&quot;")],
  ]);
});

test("formulas", () => {
  same([
    ["It is $\\frac{731}{12}$ dollars.", p("It is 731 / 12 dollars.")],
    ["$\\frac{a + b}{\\frac{c}{2}}$", p("(a + b) / (c / 2)")],
    ["$$\\text{margin} = \\frac{volume}{leverage} \\times 100\\%$$", p("margin = volume / leverage × 100%")],
    ["$$\nx = \\sqrt{y + 1}\n$$", p("x = √(y + 1)")],
    ["\\[ a \\leq b \\]", p("a ≤ b")],
    ["\\(x^{2}\\) and $y^{n+1}$ and $z_{max}$", p("x^2 and y^(n+1) and z_max")],
    ["A $\\rightarrow$ B \\rightarrow C", p("A → B → C")],
    ["$5 \\times 3 and $6", p("$5 × 3 and $6")],
    ["$\\left( 1.5 \\right)$ and $\\unknown{4} \\times 2$", p("( 1.5 ) and \\unknown4 × 2")],
  ]);
});

test("lists keep their numbers and levels", () => {
  const li = (n, s) => `<li value="${n}">${s}</li>`;
  same([
    ["1. a\n\n2. b\n\n3. c", `<ol>${li(1, "a")}${li(2, "b")}${li(3, "c")}</ol>`],
    ["1. a\n1. b\n1. c", `<ol>${li(1, "a")}${li(2, "b")}${li(3, "c")}</ol>`],
    ["3. a\n2. b\n1. c", `<ol>${li(3, "a")}${li(2, "b")}${li(1, "c")}</ol>`],
    ["1. a\n\nText.\n\n2. b", `<ol>${li(1, "a")}</ol><p>Text.</p><ol>${li(2, "b")}</ol>`],
    ["1. a\n- x\n2. b", `<ol>${li(1, "a")}</ol><ul><li>x</li></ul><ol>${li(2, "b")}</ol>`],
    ["1. a\n   - x\n   - y\n2. b", `<ol>${li(1, "a<ul><li>x</li><li>y</li></ul>")}${li(2, "b")}</ol>`],
    ["- a\n  - b\n    - c\n- d", "<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>"],
    ["* a\n    * b\n* c", "<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>"],
    ["- a\n  goes on\n- b", "<ul><li>a goes on</li><li>b</li></ul>"],
    ["- a\n\n  more\n\nEnd", "<ul><li>a<p>more</p></li></ul><p>End</p>"],
    ["2026. That was the year.", p("2026. That was the year.")],
    ["1. a\n   ```\n   x = 1\n     y\n   ```\n2. b", `<ol>${li(1, "a<pre><code>x = 1  y</code></pre>")}${li(2, "b")}</ol>`],
  ]);
});

test("tables, headings, quotes and lines", () => {
  same([
    ["| a | b |\n|---|:-:|\n| 1 | `x|y` |\n| 2 \\| 3 |", "<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody>"
      + "<tr><td>1</td><td><code>x|y</code></td></tr><tr><td>2 | 3</td><td></td></tr></tbody></table>"],
    ["a | b", p("a | b")],
    ["## Two\nText\n---\n> q\n> - x", "<h2>Two</h2><p>Text</p><hr><blockquote><p>q</p><ul><li>x</li></ul></blockquote>"],
    ["Intro:\n| a | b |\n|---|---|\n| 1 | 2 |", "<p>Intro:</p><table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>"],
    ["```py\na_b * c * d\n", "<pre><code>a_b * c * d</code></pre>"],
    ["#1 priority", p("#1 priority")],
  ]);
});

test("no letter or number is ever lost, and odd text is read quickly", () => {
  const bits = ["731", "word", " ", "\n", "\n\n", "**", "*", "_", "`", "$", "- ", "1. ", "| ", "|---|", "  ", "> ", "# ", "a_b", "C:\\x", "(", ")", "```", "~", "ሰላም", "\\", "+ ", "$$", "{", "}"];
  let seed = 7;
  const next = () => (seed = (seed * 48271) % 2147483647);
  const signs = (s) => (s.match(/[\p{L}\p{N}]/gu) ?? []).sort().join("");
  for (let n = 0; n < 20000; n++) {
    const s = Array.from({ length: 2 + (next() % 24) }, () => bits[next() % bits.length]).join("");
    const out = markdownToHtml(s);
    // Numbers in front of a list go into the item's value; the language after ``` is not shown.
    if (s.includes("```") || /^[\s>]*(?:[-*•]\s+)*\d{1,3}[.)]\s/m.test(s) || /value=/.test(out)) continue;
    const seen = out.replace(/<[^>]*>/g, "").replace(/&(?:amp|lt|gt|quot);/g, "");
    assert.equal(signs(seen), signs(s), JSON.stringify(s));
  }
  for (const s of ["**a ", "*a ", "_a ", "`", "* ", "| ", "$\\frac{", "***", "> ", "- a\n  ", "<br", "\\(", "a|", "1. ", " "]) {
    const t = performance.now();
    markdownToHtml(s.repeat(5000));
    assert.ok(performance.now() - t < 1500, `slow: ${JSON.stringify(s)} ${Math.round(performance.now() - t)} ms`);
  }
});
