import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

const load = async (file) => {
  const js = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), { compilerOptions: { module: "ESNext", target: "ES2022" } }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
};

// The same cases as in the backend's tests/test_names_and_numbers.py: both must give one name.
test("a chat gets the same name here as in the backend", async () => {
  const { titleOf } = await load("../src/lib/title.ts");
  assert.equal(
    titleOf("How is the profit and loss of a buy position calculated, and which price does it use?"),
    "How is the profit and loss of a buy position calculated, and…",
  );
  assert.equal(titleOf("  two\n lines  "), "two lines");
  assert.equal(titleOf("x".repeat(100)), "x".repeat(60) + "…");
  assert.equal(titleOf("a".repeat(60)), "a".repeat(60));
});

test("file sizes", async () => {
  const { fileSize } = await load("../src/lib/file-size.ts");
  assert.deepEqual([0, 900, 10850, 1048575, 5 * 1024 ** 2, 300 * 1024 ** 3].map(fileSize), ["0 B", "900 B", "10.6 KB", "1024 KB", "5.0 MB", "300 GB"]);
});
